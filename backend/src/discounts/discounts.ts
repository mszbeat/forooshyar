import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma, ProductDiscount } from '@prisma/client';
import { z } from 'zod';

export class DiscountError extends BadRequestException {}
const integer = z.number().int().min(1).max(2147483647);
export const discountInput = z.object({
  code: z.string().trim().transform(v => v.toUpperCase()).pipe(z.string().regex(/^[A-Z0-9_-]{3,32}$/)),
  mode: z.enum(['PERCENT', 'FINAL_PRICE']),
  percent: z.number().int().min(1).max(99).nullable(),
  allProducts: z.boolean(),
  productIds: z.array(z.string().uuid()).max(1000),
  finalPrices: z.record(z.string().uuid(), integer),
  startsAt: z.string().datetime({ offset: true }),
  expiresAt: z.string().datetime({ offset: true }),
  totalLimit: integer.nullable(),
  perUserLimit: integer.nullable(),
  active: z.boolean(),
}).strict().superRefine((v, ctx) => {
  if (new Date(v.expiresAt) <= new Date(v.startsAt)) ctx.addIssue({code:'custom', message:'تاریخ پایان باید بعد از شروع باشد.'});
  if (v.mode === 'PERCENT' && v.percent == null) ctx.addIssue({code:'custom', message:'درصد باید عدد صحیح بین ۱ تا ۹۹ باشد.'});
  if (!v.allProducts && !v.productIds.length) ctx.addIssue({code:'custom', message:'محصول انتخاب کنید.'});
  if (v.perUserLimit && v.totalLimit && v.perUserLimit > v.totalLimit) ctx.addIssue({code:'custom', message:'سقف هر مشتری نمی‌تواند از سقف کل بیشتر باشد.'});
});
export function normalizeCode(code: string) { return code.trim().toUpperCase(); }
export function calculateDiscount(original: number, mode: 'PERCENT'|'FINAL_PRICE', value: number) {
  if (!Number.isInteger(original) || original <= 0 || !Number.isInteger(value)) throw new DiscountError('قیمت و تخفیف باید عدد صحیح معتبر باشند.');
  if (mode === 'PERCENT' && (value < 1 || value > 99)) throw new DiscountError('درصد تخفیف باید بین ۱ تا ۹۹ باشد.');
  const price = mode === 'PERCENT' ? Math.round(original * (100 - value) / 100) : value;
  if (price < 0 || (mode === 'FINAL_PRICE' && (price < 1 || price >= original))) throw new DiscountError('قیمت نهایی باید مثبت و کمتر از قیمت اصلی باشد.');
  return { price, percent: mode === 'PERCENT' ? value : Math.round((original - price) * 100 / original) };
}
export function checkAvailability(code: ProductDiscount, total: number, customer: number, now = new Date()) {
  if (!code.active || code.deletedAt) throw new DiscountError('کد تخفیف غیرفعال است.');
  if (now < code.startsAt || now >= code.expiresAt) throw new DiscountError('کد تخفیف هنوز فعال نشده یا منقضی شده است.');
  if (code.totalLimit !== null && total >= code.totalLimit) throw new DiscountError('سقف استفاده از کد تخفیف تکمیل شده است.');
  if (code.perUserLimit !== null && customer >= code.perUserLimit) throw new DiscountError('سقف استفاده شما از این کد تکمیل شده است.');
}
export function discountedUnit(code: ProductDiscount, productId: string, original: number) {
  if (!code.allProducts && !code.productIds.includes(productId)) return original;
  if (code.mode === 'PERCENT') return calculateDiscount(original, code.mode, code.percent!).price;
  const price = (code.finalPrices as Record<string, number>)[productId];
  if (price == null) throw new DiscountError('قیمت تخفیفی این محصول تعیین نشده است.');
  return calculateDiscount(original, code.mode, price).price;
}
export async function lockDiscount(tx: Prisma.TransactionClient, shopId: string, code: string, customerKey: string) {
  const rows = await tx.$queryRaw<{id:string}[]>`SELECT id FROM "ProductDiscount" WHERE "shopId" = ${shopId}::uuid AND code = ${normalizeCode(code)} FOR UPDATE`;
  if (!rows.length) throw new DiscountError('کد تخفیف معتبر نیست.');
  const coupon = await tx.productDiscount.findUniqueOrThrow({where:{id: rows[0].id}});
  const total = await tx.productDiscountUse.count({where:{discountId:coupon.id}});
  const customer = await tx.productDiscountUse.count({where:{discountId:coupon.id,customerKey}});
  checkAvailability(coupon,total,customer);
  return coupon;
}
export async function prepareDiscount(tx: Prisma.TransactionClient, shopId: string, body: unknown) {
  const parsed = discountInput.safeParse(body);
  if (!parsed.success) {
    const issue=parsed.error.issues[0];
    const labels:Record<string,string>={code:'کد باید شامل ۳ تا ۳۲ حرف انگلیسی، عدد، خط فاصله یا زیرخط باشد.',percent:'درصد تخفیف باید عدد صحیح بین ۱ تا ۹۹ باشد.',finalPrices:'قیمت نهایی باید عدد صحیح مثبت باشد.',startsAt:'تاریخ شروع معتبر نیست.',expiresAt:'تاریخ پایان معتبر نیست.',totalLimit:'سقف کل مصرف باید عدد صحیح مثبت باشد.',perUserLimit:'سقف هر مشتری باید عدد صحیح مثبت باشد.',productIds:'محصولات انتخاب‌شده معتبر نیستند.'};
    throw new BadRequestException(issue.code==='custom'?issue.message:labels[String(issue.path[0])]??'اطلاعات کد معتبر نیست.');
  }
  const v = parsed.data;
  const ids = [...new Set(v.productIds)];
  const products = await tx.product.findMany({where:{shopId, active:true, ...(v.allProducts ? {} : {id:{in:ids}})},include:{variants:{where:{active:true},select:{price:true}}}});
  if (!v.allProducts && products.length !== ids.length) throw new BadRequestException('محصول انتخاب‌شده متعلق به این فروشگاه نیست یا غیرفعال است.');
  if (v.mode === 'FINAL_PRICE') {
    if (!products.length || Object.keys(v.finalPrices).length !== products.length) throw new BadRequestException('برای هر محصول قیمت نهایی وارد کنید.');
    for (const p of products) {
      const prices = p.variants.length ? p.variants.map(x=>x.price) : [p.defaultPrice ?? 0];
      if (!Object.hasOwn(v.finalPrices,p.id)) throw new BadRequestException('قیمت نهایی همه محصولات را وارد کنید.');
      for (const price of prices) calculateDiscount(price,v.mode,v.finalPrices[p.id]);
    }
  }
  return {...v, productIds:v.allProducts?[]:ids, percent:v.mode==='PERCENT'?v.percent:null, finalPrices:v.mode==='FINAL_PRICE'?v.finalPrices:{}, startsAt:new Date(v.startsAt), expiresAt:new Date(v.expiresAt)};
}
export function translateDiscountError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('این کد قبلاً در فروشگاه ثبت شده است.');
  throw error;
}
