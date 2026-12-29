import { Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, Principal } from '../auth/auth.guard';
import { PrismaService } from '../database/prisma.service';
import { prepareDiscount, translateDiscountError } from './discounts';
type Request = {principal: Principal};
@Controller('product-discounts')
@UseGuards(AuthGuard)
export class ProductDiscountsController {
  constructor(private readonly db:PrismaService){}
  @Get() list(@Req() req:Request) {
    return this.db.productDiscount.findMany({where:{shopId:req.principal.shopId,deletedAt:null},orderBy:{createdAt:'desc'},include:{_count:{select:{uses:true}}}});
  }
  @Post() async create(@Req() req:Request,@Body() body:unknown){
    try {return await this.db.$transaction(async tx=>tx.productDiscount.create({data:{shopId:req.principal.shopId,...await prepareDiscount(tx,req.principal.shopId,body)}}));}
    catch(e){translateDiscountError(e);}
  }
  @Patch(':id') async edit(@Req() req:Request,@Param('id',ParseUUIDPipe) id:string,@Body() body:unknown){
    try {return await this.db.$transaction(async tx=>{
      const data=await prepareDiscount(tx,req.principal.shopId,body);
      const result=await tx.productDiscount.updateMany({where:{id,shopId:req.principal.shopId,deletedAt:null},data});
      if(!result.count)throw new NotFoundException();
      return tx.productDiscount.findUniqueOrThrow({where:{id}});
    });}catch(e){translateDiscountError(e);}
  }
  @Patch(':id/deactivate') async deactivate(@Req() req:Request,@Param('id',ParseUUIDPipe) id:string){
    const result=await this.db.productDiscount.updateMany({where:{id,shopId:req.principal.shopId,deletedAt:null},data:{active:false}});
    if(!result.count)throw new NotFoundException(); return {ok:true};
  }
  @Delete(':id') async remove(@Req() req:Request,@Param('id',ParseUUIDPipe) id:string){
    const result=await this.db.productDiscount.updateMany({where:{id,shopId:req.principal.shopId,deletedAt:null},data:{active:false,deletedAt:new Date()}});
    if(!result.count)throw new NotFoundException(); return {ok:true};
  }
}
