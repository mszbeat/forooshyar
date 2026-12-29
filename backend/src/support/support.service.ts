import { BadRequestException, Injectable, NotFoundException, Optional, UnauthorizedException } from '@nestjs/common';
import { Prisma, SupportStatus } from '@prisma/client';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { PrismaService } from '../database/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { interval, map, merge, of, filter, takeUntil, timer } from 'rxjs';
export const categories = ['technical','billing','order','account','other'] as const;
export type TicketAccess = {role:'admin'} | {role:'seller';ownerId:string};
export type Upload = Express.Multer.File | undefined;
const hash = (token:string) => createHash('sha256').update(token).digest('hex');
export function ticketWhere(access:TicketAccess):Prisma.SupportTicketWhereInput {
  if(access.role==='admin') return {};
  if(access.role==='seller' && access.ownerId) return {ownerId:access.ownerId};
  throw new UnauthorizedException();
}
export function plainText(value:unknown, max=4000) {
  if(typeof value!=='string') throw new BadRequestException('متن پیام معتبر نیست.');
  // All message content is plain text, never HTML. Remove control and bidi override characters.
  const text=value.normalize('NFC').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim();
  if(!text || text.length>max)throw new BadRequestException(`متن باید بین ۱ تا ${max} نویسه باشد.`);
  return text;
}
export function attachment(file:Upload) {
  if(!file) return {};
  const b=file.buffer;
  const mime=b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'image/png':
    b[0]===255&&b[1]===216&&b[2]===255?'image/jpeg':b.subarray(0,5).toString()==='%PDF-'?'application/pdf':null;
  if(!mime || mime!==file.mimetype || !b.length || b.length>2*1024*1024)throw new BadRequestException('فقط PNG، JPEG یا PDF حداکثر ۲ مگابایت مجاز است.');
  const ext=mime==='image/png'?'png':mime==='image/jpeg'?'jpg':'pdf';
  return {fileData:b,fileMime:mime,fileName:`attachment.${ext}`};
}
const fields={id:true,subject:true,category:true,status:true,adminUnread:true,userUnread:true,createdAt:true,updatedAt:true} as const;
const messageFields={id:true,sender:true,body:true,fileName:true,fileMime:true,createdAt:true} as const;
@Injectable()
export class SupportService {
  constructor(private readonly db:PrismaService, @Optional() private readonly realtime?:RealtimeService){}
  private announce(ownerId:string|null, ticketId:string){
    this.realtime?.emitAdmin('support',{ticketId});
    if(ownerId) this.realtime?.emit('support:user:'+ownerId,'support',{ticketId});
  }
  events(access:TicketAccess){
    const stream=access.role==='admin'?RealtimeService.ADMIN_STREAM:'support:user:'+access.ownerId;
    return merge(of({data:{type:'ready'}}),interval(12000).pipe(map(()=>({data:{type:'ping'}}))),
      (this.realtime?.stream([stream])??of()).pipe(filter(event=>event.type==='support'),map(event=>({data:{type:'support',ticketId:event.data?.ticketId}})))).pipe(takeUntil(timer(50000)));
  }
  async unread(access:TicketAccess){
    const where={...ticketWhere(access),...(access.role==='admin'?{adminUnread:true}:{userUnread:true})};
    const [items,total]=await this.db.$transaction([
      this.db.supportTicket.findMany({where,select:fields,orderBy:{updatedAt:'desc'},take:50}),
      this.db.supportTicket.count({where}),
    ]);
    return {items,total};
  }
  // Ownership proof is the original unguessable capability, supplied only from the
  // historical browser after login. No email guessing, no automatic reassignment.
  async claim(ownerId:string, body:unknown){
    const parsed=z.object({id:z.string().uuid(),key:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}).safeParse(body);
    if(!parsed.success)throw new BadRequestException('مدرک مالکیت معتبر نیست.');
    const {id,key}=parsed.data;
    const result=await this.db.supportTicket.updateMany({where:{id,ownerId:null,guestTokenHash:hash(key)},data:{ownerId,guestTokenHash:null}});
    if(!result.count){
      const existing=await this.db.supportTicket.findFirst({where:{id,ownerId},select:{id:true}});
      if(!existing)throw new NotFoundException('مالکیت تیکت قابل تأیید نیست.');
      return {id};
    }
    this.announce(ownerId,id);return {id};
  }
  async legacyCount(){return {total:await this.db.supportTicket.count({where:{ownerId:null}})};}

  async create(access:Exclude<TicketAccess,{role:'admin'}>,body:Record<string,unknown>,file:Upload) {
    const subject=plainText(body.subject,140), message=plainText(body.message), category=z.enum(categories).safeParse(body.category);
    if(!category.success)throw new BadRequestException('دسته‌بندی معتبر نیست.');
    if(access.role!=='seller'||!access.ownerId)throw new UnauthorizedException();
    const ticket=await this.db.supportTicket.create({data:{subject,category:category.data,ownerId:access.ownerId,messages:{create:{sender:'USER',body:message,...attachment(file)}}},select:fields});
    this.announce(access.ownerId,ticket.id);return ticket;
  }
  async list(access:TicketAccess,q:string,status:string,page:number,category?:string) {
    const query=typeof q==='string'?q.trim().slice(0,140):'';
    const where:Prisma.SupportTicketWhereInput={...ticketWhere(access),...(query?{subject:{contains:query,mode:'insensitive'}}:{}),...(categories.includes(category as typeof categories[number])?{category}:{}),...(['OPEN','ANSWERED','CLOSED'].includes(status)?{status:status as SupportStatus}:{})};
    const safePage=Number.isSafeInteger(page)?Math.max(1,Math.min(100000,page)):1;
    const [items,total,unread]=await this.db.$transaction([
      this.db.supportTicket.findMany({where,select:{...fields,...(access.role==='admin'?{owner:{select:{email:true}}}:{})},orderBy:{updatedAt:'desc'},skip:(safePage-1)*20,take:20}),
      this.db.supportTicket.count({where}),
      this.db.supportTicket.count({where:{...ticketWhere(access),...(access.role==='admin'?{adminUnread:true}:{userUnread:true})}}),
    ]);
    return {items,total,unread,page:safePage};
  }
  async summary(access:TicketAccess,id:string){
    const row=await this.db.supportTicket.findFirst({where:{id,...ticketWhere(access)},select:fields});
    if(!row)throw new NotFoundException('تیکت پیدا نشد.');
    return row;
  }
  async detail(access:TicketAccess,id:string) {
    return this.db.$transaction(async tx=>{
      const row=await tx.supportTicket.findFirst({where:{id,...ticketWhere(access)},select:{id:true,updatedAt:true}});
      if(!row)throw new NotFoundException('تیکت پیدا نشد.');
      await tx.supportTicket.updateMany({where:{id,updatedAt:row.updatedAt,...ticketWhere(access)},data:{...(access.role==='admin'?{adminUnread:false}:{userUnread:false}),updatedAt:row.updatedAt}});
      return tx.supportTicket.findUniqueOrThrow({where:{id},select:{...fields,messages:{select:messageFields,orderBy:[{createdAt:'asc'},{id:'asc'}]}}});
    });
  }
  async reply(access:TicketAccess,id:string,body:Record<string,unknown>,file:Upload) {
    const data={body:plainText(body.message),...attachment(file)};
    const result=await this.db.$transaction(async tx=>{
      const result=await tx.supportTicket.updateMany({where:{id,...ticketWhere(access),status:{not:'CLOSED'}},data:access.role==='admin'?{status:'ANSWERED',userUnread:true,adminUnread:false}:{status:'OPEN',adminUnread:true,userUnread:false}});
      if(!result.count) throw new NotFoundException('تیکت پیدا نشد یا بسته شده است.');
      const message=await tx.supportMessage.create({data:{ticketId:id,sender:access.role==='admin'?'ADMIN':'USER',...data},select:messageFields});
      const ticket=await tx.supportTicket.findUniqueOrThrow({where:{id},select:{ownerId:true}});
      return {message,ownerId:ticket.ownerId};
    });
    this.announce(result.ownerId,id);return result.message;
  }
  async status(id:string,status:unknown) {
    const parsed=z.enum(['OPEN','ANSWERED','CLOSED']).safeParse(status);
    if(!parsed.success)throw new BadRequestException('وضعیت معتبر نیست.');
    const result=await this.db.supportTicket.updateMany({where:{id},data:{status:parsed.data,userUnread:true,adminUnread:false}});
    if(!result.count)throw new NotFoundException();
    const ticket=await this.db.supportTicket.findUniqueOrThrow({where:{id},select:{ownerId:true}});this.announce(ticket.ownerId,id);return {ok:true};
  }
  async download(access:TicketAccess,id:string,messageId:string) {
    const row=await this.db.supportMessage.findFirst({where:{id:messageId,ticketId:id,ticket:ticketWhere(access)},select:{fileData:true,fileMime:true,fileName:true}});
    if(!row?.fileData)throw new NotFoundException('فایل پیدا نشد.');
    return row;
  }
  async contacts(){
    const row=await this.db.appSetting.findUnique({where:{key:'SUPPORT_CONTACTS'}});
    try {return contactsSchema.parse(JSON.parse(row?.value??'{}'));}catch{return contactsSchema.parse({});}
  }
  async saveContacts(body:unknown,adminId:string){
    const value=contactsSchema.safeParse(body);
    if(!value.success)throw new BadRequestException('شماره، ایمیل یا لینک تماس نامعتبر است.');
    await this.db.appSetting.upsert({where:{key:'SUPPORT_CONTACTS'},create:{key:'SUPPORT_CONTACTS',value:JSON.stringify(value.data),updatedBy:adminId},update:{value:JSON.stringify(value.data),updatedBy:adminId}});
    return value.data;
  }
}
const link=(hosts:string[])=>z.string().max(250).refine(v=>{if(!v)return true;try{const u=new URL(v);return u.protocol==='https:'&&hosts.includes(u.hostname)&&!u.username&&!u.password;}catch{return false;}}).default('');
const contactsSchema=z.object({
  phone:z.string().transform(v=>v.replace(/[۰-۹٠-٩]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.includes(d)?'۰۱۲۳۴۵۶۷۸۹'.indexOf(d):'٠١٢٣٤٥٦٧٨٩'.indexOf(d))).trim()).pipe(z.string().regex(/^[+\d\s()-]{0,30}$/)).default(''),
  email:z.union([z.string().email().max(150),z.literal('')]).default(''),
  telegram:link(['t.me','telegram.me']),
  instagram:link(['instagram.com','www.instagram.com']),
  hours:z.string().max(150).default(''),
}).strict();
