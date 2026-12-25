import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { SupportService } from '../src/support/support.service';
import { RealtimeService } from '../src/realtime/realtime.service';
import { AdminGuard } from '../src/admin/admin.guard';
const owner=randomUUID(),other=randomUUID(),id=randomUUID(),key='A'.repeat(43);
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
test('legacy claim requires exact verified capability, atomically consumes it and does not transfer owned tickets',async()=>{
 let ticket={id,ownerId:null as string|null,guestTokenHash:hash(key) as string|null};
 const db={supportTicket:{updateMany:async({where,data}:any)=>{if(ticket.id!==where.id||ticket.ownerId!==where.ownerId||ticket.guestTokenHash!==where.guestTokenHash)return {count:0};ticket={...ticket,...data};return {count:1}},findFirst:async({where}:any)=>ticket.id===where.id&&ticket.ownerId===where.ownerId?{id}:null}} as any;
 const service=new SupportService(db);
 await assert.rejects(service.claim(owner,{id,key:'B'.repeat(43)}));assert.equal(ticket.ownerId,null);
 await service.claim(owner,{id,key});assert.equal(ticket.ownerId,owner);assert.equal(ticket.guestTokenHash,null);
 await service.claim(owner,{id,key});await assert.rejects(service.claim(other,{id,key}));
});
test('concurrent live owner, admin and unrelated user streams: commits deliver create, reply and status only to permitted streams',async()=>{
 const events=new RealtimeService();let stored:any=null;const messages:any[]=[];
 const ticketModel={create:async({data}:any)=>{stored={...data,id,status:'OPEN',updatedAt:new Date(),createdAt:new Date(),adminUnread:true,userUnread:false};messages.push({id:randomUUID(),...data.messages.create});return stored},updateMany:async({where,data}:any)=>{if(where.id!==id||(where.ownerId&&where.ownerId!==stored.ownerId)||stored.status==='CLOSED')return{count:0};Object.assign(stored,data);return{count:1}},findUniqueOrThrow:async()=>stored,findFirst:async({where}:any)=>where.ownerId&&where.ownerId!==stored.ownerId?null:stored};
 const tx={supportTicket:ticketModel,supportMessage:{create:async({data}:any)=>{const message={id:randomUUID(),...data};messages.push(message);return message},findFirst:async({where}:any)=>where.ticket.ownerId!==stored.ownerId?null:{fileData:Buffer.from('%PDF-1.7'),fileMime:'application/pdf',fileName:'attachment.pdf'}}};
 const db={...tx,$transaction:async(fn:any)=>fn(tx)} as any;
 const service=new SupportService(db,events);const admin:unknown[]=[],own:unknown[]=[],foreign:unknown[]=[];
 const subs=[service.events({role:'admin'}).subscribe(e=>admin.push(e.data)),service.events({role:'seller',ownerId:owner}).subscribe(e=>own.push(e.data)),service.events({role:'seller',ownerId:other}).subscribe(e=>foreign.push(e.data))];
 try{
  await service.create({role:'seller',ownerId:owner},{subject:'subject',category:'other',message:'hello'},undefined);
  await service.reply({role:'admin'},id,{message:'answer'},undefined);
  await assert.rejects(service.reply({role:'seller',ownerId:other},id,{message:'intrusion'},undefined));
  await assert.rejects(service.download({role:'seller',ownerId:other},id,messages[0].id));
  assert.ok(await service.download({role:'seller',ownerId:owner},id,messages[0].id));
  await service.status(id,'CLOSED');
  assert.equal(admin.length,4);assert.deepEqual(admin,own);assert.deepEqual(foreign,[{type:'ready'}]);
  assert.equal(messages.length,2);assert.equal(stored.status,'CLOSED');
  assert.deepEqual(own.slice(1),Array.from({length:3},()=>({type:'support',ticketId:id})));
 }finally{subs.forEach(s=>s.unsubscribe());events.onModuleDestroy()}
});
test('seed admin cannot access protected routes before changing password but may check auth and change it',async()=>{
 const guard=new AdminGuard({verifyAsync:async()=>({sub:owner,kind:'admin'})} as any,{platformAdmin:{findUnique:async()=>({id:owner,email:'admin@example.invalid',name:'test',mustChangePassword:true})}} as any);
 const context=(path:string,method:string)=>({switchToHttp:()=>({getRequest:()=>({headers:{authorization:'Bearer test'},path,method})})}) as any;
 await assert.rejects(guard.canActivate(context('/admin/support/tickets','GET')),e=>(e as any).getStatus()===403);
 assert.equal(await guard.canActivate(context('/admin/auth/me','GET')),true);
 assert.equal(await guard.canActivate(context('/admin/auth/password','POST')),true);
});
