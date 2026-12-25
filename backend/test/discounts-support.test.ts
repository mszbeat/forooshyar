import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateDiscount, checkAvailability, discountedUnit, normalizeCode, prepareDiscount, lockDiscount } from '../src/discounts/discounts';
import { attachment, plainText, ticketWhere, SupportService } from '../src/support/support.service';
import type { ProductDiscount } from '@prisma/client';
const coupon: ProductDiscount = {id:'coupon',shopId:'shop',code:'SAVE10',mode:'PERCENT',percent:10,allProducts:true,productIds:[],finalPrices:{},startsAt:new Date('2025-01-01'),expiresAt:new Date('2030-01-01'),totalLimit:3,perUserLimit:1,active:true,deletedAt:null,createdAt:new Date(),updatedAt:new Date()};
test('discount percentage uses nearest integer; exact final price is never reconstructed from rounded percentage',()=>{
 assert.deepEqual(calculateDiscount(101,'PERCENT',25),{price:76,percent:25});
 assert.deepEqual(calculateDiscount(999,'FINAL_PRICE',743),{price:743,percent:26});
 assert.throws(()=>calculateDiscount(100,'PERCENT',100));
 assert.throws(()=>calculateDiscount(100,'PERCENT',0));
 assert.throws(()=>calculateDiscount(100,'PERCENT',10.5));
 assert.throws(()=>calculateDiscount(100,'FINAL_PRICE',100));
 assert.throws(()=>calculateDiscount(100,'FINAL_PRICE',99.9));
});
test('code normalization, status, date and usage boundaries',()=>{
 assert.equal(normalizeCode(' save10 '),'SAVE10');
 assert.doesNotThrow(()=>checkAvailability(coupon,2,0,new Date('2026-01-01')));
 assert.throws(()=>checkAvailability(coupon,3,0,new Date('2026-01-01')));
 assert.throws(()=>checkAvailability(coupon,0,1,new Date('2026-01-01')));
 assert.throws(()=>checkAvailability(coupon,0,0,coupon.expiresAt));
 assert.throws(()=>checkAvailability(coupon,0,0,new Date('2024-01-01')));
 assert.throws(()=>checkAvailability({...coupon,active:false},0,0,new Date('2026-01-01')));
});
test('selected scope ignores unrelated products; fixed price applies exactly',()=>{
 const selected={...coupon,allProducts:false,productIds:['product']};
 assert.equal(discountedUnit(selected,'other',1234),1234);
 assert.equal(discountedUnit(selected,'product',101),91);
 assert.equal(discountedUnit({...selected,mode:'FINAL_PRICE',finalPrices:{product:743}},'product',999),743);
 assert.throws(()=>discountedUnit({...selected,mode:'FINAL_PRICE',finalPrices:{}},'product',999));
});
test('seller cannot save another shop product; input rejects fractional prices and code dates',async()=>{
 const id='00000000-0000-4000-8000-000000000001';
 const body={code:'save20',mode:'PERCENT',percent:20,allProducts:false,productIds:[id],finalPrices:{},startsAt:'2026-01-01T00:00:00Z',expiresAt:'2030-01-01T00:00:00Z',totalLimit:5,perUserLimit:1,active:true};
 const tx={product:{findMany:async(args:any)=>{assert.equal(args.where.shopId,'shop');return []}}} as any;
 await assert.rejects(prepareDiscount(tx,'shop',body),/متعلق/);
 await assert.rejects(prepareDiscount(tx,'shop',{...body,percent:1.5}));
 await assert.rejects(prepareDiscount(tx,'shop',{...body,expiresAt:body.startsAt}));
});
test('coupon locks row before counting uses and rejects exhausted code',async()=>{
 const calls:string[]=[];
 const tx={$queryRaw:async(strings:TemplateStringsArray,...values:unknown[])=>{calls.push('lock');assert.match(strings.join(''),/FOR UPDATE/);assert.deepEqual(values,['shop','SAVE10']);return [{id:'coupon'}]},productDiscount:{findUniqueOrThrow:async()=>coupon},productDiscountUse:{count:async()=>{calls.push('count');return 3}}} as any;
 await assert.rejects(lockDiscount(tx,'shop','save10','chat'),/سقف/);
 assert.equal(calls[0],'lock');
});
test('ticket access requires a logged-in owner or admin; guest access is disabled',()=>{
 assert.deepEqual(ticketWhere({role:'seller',ownerId:'owner1'}),{ownerId:'owner1'});
 assert.deepEqual(ticketWhere({role:'admin'}),{});
 assert.throws(()=>ticketWhere({role:'guest',token:'A'.repeat(43)} as any));
 assert.throws(()=>ticketWhere({role:'seller',ownerId:''}));
});
test('ticket detail and replies enforce ownership and deny closed or inaccessible ticket',async()=>{
 const tx={supportTicket:{findFirst:async(args:any)=>{assert.equal(args.where.ownerId,'owner1');return null},updateMany:async(args:any)=>{assert.equal(args.where.ownerId,'owner1');return {count:0}}}};
 const db={$transaction:async(fn:any)=>fn(tx)} as any;
 const service=new SupportService(db);
 await assert.rejects(service.detail({role:'seller',ownerId:'owner1'},'other'),/پیدا نشد/);
 await assert.rejects(service.reply({role:'seller',ownerId:'owner1'},'other',{message:'hello'},undefined),/پیدا نشد/);
});
test('support messages are plain text; uploaded files require matching magic bytes and size',()=>{
 assert.equal(plainText('  hello\u0000  '),'hello');assert.throws(()=>plainText(''));
 assert.throws(()=>attachment({buffer:Buffer.from('<html>'),mimetype:'image/png'} as any));
 assert.throws(()=>attachment({buffer:Buffer.alloc(2*1024*1024+1),mimetype:'application/pdf'} as any));
 assert.equal(attachment({buffer:Buffer.from('%PDF-1.7'),mimetype:'application/pdf'} as any).fileName,'attachment.pdf');
});

test('admin contact settings are persisted and returned unchanged by public reads',async()=>{
 let row:any;
 const db={appSetting:{findUnique:async({where}:any)=>{assert.equal(where.key,'SUPPORT_CONTACTS');return row},upsert:async({where,create,update}:any)=>{assert.equal(where.key,'SUPPORT_CONTACTS');row=row?{...row,...update}:create}}} as any;
 const service=new SupportService(db);
 assert.deepEqual(await service.contacts(),{phone:'',email:'',telegram:'',instagram:'',hours:''});
 const values={phone:'+98 912 000 0000',email:'support@example.invalid',telegram:'https://t.me/sellora_example',instagram:'https://www.instagram.com/sellora_example/',hours:'شنبه تا چهارشنبه'};
 assert.deepEqual(await service.saveContacts(values,'admin-test'),values);
 assert.equal(row.updatedBy,'admin-test');
 assert.deepEqual(await service.contacts(),values);
 await assert.rejects(service.saveContacts({...values,telegram:'javascript:alert(1)'},'other'));
 assert.deepEqual(await service.contacts(),values);
 await service.saveContacts({...values,phone:'۰۹۱۲۰۰۰۰۰۰۰'},'admin-test');
 assert.equal((await service.contacts()).phone,'09120000000');
 await service.saveContacts({...values,phone:''},'admin-test');
 assert.equal((await service.contacts()).phone,'');
});
