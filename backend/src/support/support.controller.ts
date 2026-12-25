import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, Sse, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { AuthGuard, Principal } from '../auth/auth.guard';
import { AdminGuard } from '../admin/admin.guard';
import { SupportService, TicketAccess, Upload } from './support.service';
const upload=()=>FileInterceptor('file',{limits:{fileSize:2*1024*1024,files:1,fields:3,fieldSize:20000}});
type SellerReq={principal:Principal};
type AdminReq={admin:{id:string}};
const seller=(r:SellerReq)=>({role:'seller' as const,ownerId:r.principal.userId});
const admin={role:'admin' as const};
async function download(s:SupportService,a:TicketAccess,id:string,messageId:string,res:Response) {
  const file=await s.download(a,id,messageId);
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  return new StreamableFile(file.fileData!,{type:file.fileMime!,disposition:`attachment; filename="${file.fileName}"`});
}
@Controller('support')
export class PublicSupportController {
  constructor(private readonly service:SupportService){}
  @Get('contacts') @Header('Cache-Control','no-store') contacts(){return this.service.contacts();}

}
@Controller('seller/support')
@UseGuards(AuthGuard)
export class SellerSupportController {
  constructor(private readonly service:SupportService){}
  @Sse('events') events(@Req() r:SellerReq){return this.service.events(seller(r));}
  @Get('unread') unread(@Req() r:SellerReq){return this.service.unread(seller(r));}
  @Post('claim') @Throttle({default:{limit:30,ttl:60000}}) claim(@Req() r:SellerReq,@Body() body:unknown){return this.service.claim(r.principal.userId,body);}
  @Get('tickets') list(@Req() r:SellerReq,@Query('q') q='',@Query('status') status='',@Query('page') page='1',@Query('category') category=''){return this.service.list(seller(r),q,status,Number(page),category);}
  @Post('tickets') @UseInterceptors(upload()) create(@Req() r:SellerReq,@Body() body:Record<string,unknown>,@UploadedFile() file:Upload){return this.service.create(seller(r),body,file);}
  @Get('tickets/:id') detail(@Req() r:SellerReq,@Param('id',ParseUUIDPipe) id:string){return this.service.detail(seller(r),id);}
  @Post('tickets/:id/reply') @UseInterceptors(upload()) reply(@Req() r:SellerReq,@Param('id',ParseUUIDPipe) id:string,@Body() body:Record<string,unknown>,@UploadedFile() file:Upload){return this.service.reply(seller(r),id,body,file);}
  @Get('tickets/:id/file/:messageId') file(@Req() r:SellerReq,@Param('id',ParseUUIDPipe) id:string,@Param('messageId',ParseUUIDPipe) mid:string,@Res({passthrough:true}) res:Response){return download(this.service,seller(r),id,mid,res);}
}
@Controller('admin/support')
@UseGuards(AdminGuard)
export class AdminSupportController {
  constructor(private readonly service:SupportService){}
  @Sse('events') events(){return this.service.events(admin);}
  @Get('unread') unread(){return this.service.unread(admin);}
  @Get('legacy-count') legacyCount(){return this.service.legacyCount();}
  @Get('tickets') list(@Query('q') q='',@Query('status') status='',@Query('page') page='1',@Query('category') category=''){return this.service.list(admin,q,status,Number(page),category);}
  @Get('tickets/:id') detail(@Param('id',ParseUUIDPipe) id:string){return this.service.detail(admin,id);}
  @Post('tickets/:id/reply') @UseInterceptors(upload()) reply(@Param('id',ParseUUIDPipe) id:string,@Body() body:Record<string,unknown>,@UploadedFile() file:Upload){return this.service.reply(admin,id,body,file);}
  @Patch('tickets/:id/status') status(@Param('id',ParseUUIDPipe) id:string,@Body() body:{status:unknown}){return this.service.status(id,body.status);}
  @Get('tickets/:id/file/:messageId') file(@Param('id',ParseUUIDPipe) id:string,@Param('messageId',ParseUUIDPipe) mid:string,@Res({passthrough:true}) res:Response){return download(this.service,admin,id,mid,res);}
  @Get('contacts') @Header('Cache-Control','no-store') contacts(){return this.service.contacts();}
  @Patch('contacts') contactsSave(@Req() r:AdminReq,@Body() body:unknown){return this.service.saveContacts(body,r.admin.id);}
}
