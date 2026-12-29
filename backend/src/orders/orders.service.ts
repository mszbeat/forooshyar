import { latinDigits, localMobile } from '../common/local-input';
import { orderItems } from './order-summary';
import { variantSpec } from '../catalog/variant-combinations';
import { BadRequestException, ConflictException, forwardRef, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { AuditService } from '../logging/audit.service';
import { TelegramService } from '../telegram/telegram.service';
import { InstagramService } from '../instagram/instagram.service';
import { SmsService } from '../sms/sms.service';
import { DiscountError, discountedUnit, lockDiscount } from '../discounts/discounts';
import { orderTotal, pickDefaultMethod, shippingCostFor } from './shipping';
import { PAID_ORDER_STATUSES } from './status';

export type NewOrderItem = { variantId: string; quantity: number };

export type NewOrder = {
  chatId?: string;
  customerName: string;
  customerPhone: string;
  /** نشانی یک‌خطی آماده (از fullAddress ساخته می‌شود) */
  address: string;
  province?: string;
  city?: string;
  street?: string;
  alley?: string;
  plaque?: string;
  unit?: string;
  postalCode?: string;
  note?: string;
  items: NewOrderItem[];
  /** روش ارسال انتخاب‌شده؛ اگر نباشد، روش پیش‌فرض فروشگاه استفاده می‌شود. */
  shippingMethodId?: string;
  /** تخفیف دستی (تومان)؛ فقط سمت سرور اعمال می‌شود. */
  discount?: number;
  discountCode?: string;
  expectedCouponDiscount?: number;
};

/** سفارش پرداخت‌نشده بعد از این مدت با بازگشت موجودی لغو می‌شود. */
export const ORDER_EXPIRY_HOURS = 24;

const toman = (value: number) => `${value.toLocaleString('fa-IR')} تومان`;

function orderCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let index = 0; index < 6; index += 1) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return `FY-${out}`;
}

/**
 * سفارش‌ها.
 *
 * قاعده‌ی موجودی: **هنگام ساخت سفارش** رزرو می‌شود، نه هنگام پرداخت. اگر
 * پرداخت انجام نشد و سفارش لغو/منقضی شد، موجودی برمی‌گردد. دلیلش ساده است: اگر
 * رزرو تا پرداخت صبر کند، دو مشتری می‌توانند هم‌زمان یک عدد آخر را بخرند و
 * یکی‌شان پول داده و جنس ندارد.
 *
 * هر تغییر موجودی یک StockMovement با دلیل `order` / `order_cancel` می‌نویسد،
 * پس تاریخچه‌ی موجودی پنل هم همین رزروها را نشان می‌دهد.
 */
@Injectable()
export class OrdersService {
  private readonly logger = new Logger('Orders');

  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
    // چرخه با TelegramModule؛ بدون forwardRef این‌جا، Nest نمی‌تواند بسازد.
    @Inject(forwardRef(() => TelegramService)) private readonly telegram: TelegramService,
    // رخداد زنده: پنل باز بدون رفرش می‌فهمد سفارشی ثبت/تغییر شد.
    private readonly realtime: RealtimeService,
    @Inject(forwardRef(() => InstagramService)) private readonly instagram: InstagramService,
    private readonly sms: SmsService,
  ) {}

  async previewDiscount(shopId: string, customerKey: string, code: string, items: NewOrderItem[]) {
    return this.db.$transaction(async tx => {
      const coupon = await lockDiscount(tx,shopId,code,customerKey);
      let discount=0, subtotal=0;
      for (const item of items) {
        const variant=await tx.variant.findFirst({where:{shopId,id:item.variantId,active:true,product:{active:true}},select:{price:true,productId:true}});
        if(!variant) throw new DiscountError('محصول در دسترس نیست.');
        subtotal += variant.price*item.quantity;
        discount += (variant.price-discountedUnit(coupon,variant.productId,variant.price))*item.quantity;
      }
      if(discount<=0) throw new DiscountError('این کد برای اقلام سبد خرید تخفیفی ایجاد نمی‌کند.');
      return {code:coupon.code,discount,subtotal};
    });
  }

  // ------------------------------------------------------------------ ایجاد
  async create(shopId: string, input: NewOrder) {
    if (!input.items.length) throw new BadRequestException('سفارش بدون قلم است.');
    if (input.items.some(item => !Number.isInteger(item.quantity) || item.quantity < 1)) {
      throw new BadRequestException('تعداد هر قلم باید عدد صحیح مثبت باشد.');
    }

    const created = await this.db.$transaction(async tx => {
      const items: Prisma.OrderItemUncheckedCreateWithoutOrderInput[] = [];
      let subtotal = 0;
      let couponDiscount = 0;
      const customerKey = input.chatId || input.customerPhone;
      if (input.discountCode && !customerKey) throw new DiscountError('برای استفاده از کد، هویت مشتری لازم است.');
      const coupon = input.discountCode ? await lockDiscount(tx, shopId, input.discountCode, customerKey) : undefined;

      for (const line of input.items) {
        // decrement شرطی: اگر موجودی کافی نباشد هیچ ردیفی به‌روز نمی‌شود.
        const result = await tx.variant.updateMany({
          where: {
            id: line.variantId,
            shopId,
            active: true,
            stock: { gte: line.quantity },
            product: { active: true },
          },
          data: { stock: { decrement: line.quantity }, stockUpdatedAt: new Date() },
        });
        if (!result.count) throw new ConflictException('موجودی این محصول کافی نیست یا غیرفعال شده است.');

        const variant = await tx.variant.findFirstOrThrow({
          where: { shopId, id: line.variantId },
          select: { id: true, productId: true, price: true, size: true, color: true, optionsJson: true, product: { select: { title: true } } },
        });
        const spec = variantSpec(variant);
        subtotal += variant.price * line.quantity;
        const discountedPrice = coupon ? discountedUnit(coupon, variant.productId, variant.price) : variant.price;
        couponDiscount += (variant.price - discountedPrice) * line.quantity;

        await tx.stockMovement.create({
          data: { shopId, variantId: variant.id, delta: -line.quantity, reason: 'order', actorId: SHOP_ACTOR },
        });
        items.push({ shopId, variantId: variant.id, title: variant.product.title, spec, price: variant.price, ...(coupon ? {discountedPrice} : {}), quantity: line.quantity });
      }

      // هزینه ارسال فقط سمت سرور و از روی روش‌های فروشگاه محاسبه می‌شود؛
      // مدل و مشتری هرگز عدد را تعیین نمی‌کنند.
      const methods = await tx.shippingMethod.findMany({ where: { shopId, active: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
      const method = input.shippingMethodId
        ? methods.find(m => m.id === input.shippingMethodId) ?? null
        : pickDefaultMethod(methods);
      const shippingCost = method
        ? shippingCostFor(method, { subtotal, province: input.province ?? '', city: input.city ?? '' })
        : 0;
      if (coupon && input.expectedCouponDiscount!==undefined && couponDiscount!==input.expectedCouponDiscount) throw new DiscountError('مبلغ تخفیف تغییر کرده است؛ لطفاً کد را دوباره وارد کنید.');
      if (coupon && couponDiscount <= 0) throw new DiscountError('این کد برای اقلام سبد خرید تخفیفی ایجاد نمی‌کند.');
      const discount = coupon ? couponDiscount : Math.max(0, Math.min(input.discount ?? 0, subtotal + shippingCost));
      const total = orderTotal(subtotal, shippingCost, discount);
      if (![subtotal, shippingCost, discount, total].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=2147483647)) throw new BadRequestException('مبلغ سفارش از محدوده مجاز خارج است.');

      const order = await tx.order.create({
        data: {
          shopId,
          code: orderCode(),
          status: OrderStatus.AWAITING_PAYMENT,
          chatId: input.chatId ?? null,
          customerName: input.customerName,
          customerPhone: input.customerPhone,
          address: input.address,
          province: input.province ?? '',
          city: input.city ?? '',
          street: input.street ?? '',
          alley: input.alley ?? '',
          plaque: input.plaque ?? '',
          unit: input.unit ?? '',
          postalCode: input.postalCode ?? '',
          note: input.note ?? '',
          subtotal,
          shippingCost,
          shippingMethodId: method?.id ?? null,
          discount,
          ...(coupon ? {appliedDiscountCode:coupon.code, discountUse:{create:{discountId:coupon.id,customerKey}}} : {}),
          total,
          items: { create: items },
        },
        include: { items: true },
      });
      // The order and its two transcript entries commit or roll back together.
      if (input.chatId) {
        const scope = { shopId, chatId: input.chatId, orderId: order.id };
        await tx.chatMessage.createMany({ data: [
          { ...scope, direction: 'in', author: 'customer', text: 'درخواست ثبت سفارش ' + order.code + ' را ارسال کردم.', createdAt: order.createdAt },
          { ...scope, direction: 'out', author: 'bot', text: 'سفارش ' + order.code + ' ثبت شد و در انتظار پرداخت است.\n' + orderItems(order.items), createdAt: new Date(order.createdAt.getTime() + 1) },
        ] });
      }
      return order;
    });

    this.audit.record({
      action: 'order.create',
      entity: 'order',
      entityId: created.id,
      shopId,
      meta: { code: created.code, total: created.total, subtotal: created.subtotal, shippingCost: created.shippingCost, discount: created.discount, items: created.items.length, chatId: input.chatId ?? null },
    });
    // پنل باز، سفارش تازه را بدون رفرش می‌بیند؛ موجودی هم عوض شده است.
    if (created.chatId) this.realtime.emitShop(shopId, 'chat', { chatId: created.chatId, orderId: created.id });
    this.realtime.emitShop(shopId, 'order', { id: created.id, code: created.code, status: created.status, reason: 'created' });
    this.realtime.emitShop(shopId, 'stock', { reason: 'order', orderId: created.id });
    this.realtime.emitAdmin('order', { shopId, status: created.status });
    return created;
  }

  // ------------------------------------------------------------------ پرداخت
  /**
   * پرداخت موفق. idempotent است: اگر کاربر دو بار روی لینک برگشت بزند یا درگاه
   * دوباره callback بزند، موجودی و اعلان تکرار نمی‌شود.
   */
  async markPaid(input: { authority: string; refId?: string; provider?: string }) {
    const order = await this.db.order.findFirst({
      where: { paymentAuthority: input.authority },
      include: { items: true, shop: { select: { id: true, name: true, smsPhone: true, notifySellerBySms: true, smsEnabled: true, orderSmsEnabled: true } } },
    });
    if (!order) return { ok: false as const, reason: 'order_not_found' as const };

    if (PAID_ORDER_STATUSES.includes(order.status)) {
      return { ok: true as const, order, already: true };
    }
    if (order.status === OrderStatus.CANCELLED) {
      // پول گرفته شده ولی سفارش لغو شده؛ فروشنده باید بداند تا مرجوع کند.
      await this.telegram.notifyOwner(order.shopId, [
        `⚠️ پرداخت برای سفارش لغوشده ${order.code} انجام شد.`,
        `مبلغ: ${toman(order.total)}`,
        `کد پیگیری: ${input.refId ?? '—'}`,
        'این سفارش باید مرجوع شود یا دستی بررسی شود.',
      ].join('\n'));
      this.audit.record({ action: 'order.paid_after_cancel', entity: 'order', entityId: order.id, shopId: order.shopId, meta: { code: order.code } });
      return { ok: false as const, reason: 'cancelled' as const, order };
    }

    const paid = await this.db.order.update({
      where: { id: order.id },
      data: {
        status: OrderStatus.PAID,
        paidAt: new Date(),
        paymentRefId: input.refId ?? '',
        paymentProvider: input.provider ?? order.paymentProvider,
      },
      include: { items: true },
    });

    this.audit.record({
      action: 'order.paid',
      entity: 'order',
      entityId: paid.id,
      shopId: paid.shopId,
      meta: { code: paid.code, total: paid.total, refId: paid.paymentRefId, provider: paid.paymentProvider },
    });

    // اعلان به فروشنده و مشتری؛ خطای تلگرام نباید پرداخت را بشکند.
    void this.notifySeller(paid.id).catch(error => this.logger.warn(`notifySeller: ${String(error)}`));
    const confirmation = `پرداخت شما تأیید شد. سفارش ${paid.code} ثبت شد.`;
    this.notifyCustomer(paid, [`✅ ${confirmation}`, orderItems(paid.items), `مبلغ: ${toman(paid.total)}`,
      '', 'فروشنده برای ارسال هماهنگ می‌کند. این کد را نگه دارید.'].join('\n'));
    // پیامک سفارش opt-in است: فقط وقتی پلن آن را دارد یا افزودنی‌اش خریداری
    // شده و فروشنده در پنل روشنش کرده (`orderSmsEnabled`). پیامک مشتری پس از
    // پرداخت و پیامک فروشنده هر دو زیر همین گیت‌اند.
    if (order.shop.smsEnabled && order.shop.orderSmsEnabled) void this.sms.send(paid.customerPhone, `پرداخت تأیید شد؛ سفارش ${paid.code} به مبلغ ${toman(paid.total)} ثبت شد.\n${orderItems(paid.items)}`, 'order_customer', paid.shopId).catch(error => this.logger.warn(`customer SMS failed: ${String(error)}`));
    if (order.shop.smsEnabled && order.shop.orderSmsEnabled && order.shop.notifySellerBySms && order.shop.smsPhone) void this.sms.send(order.shop.smsPhone, `سفارش ${paid.code} پرداخت شد. مبلغ ${toman(paid.total)}؛ مشتری ${order.customerName || '—'}.`, 'order_seller', paid.shopId).catch(error => this.logger.warn(`seller SMS failed: ${String(error)}`));

    return { ok: true as const, order: paid, already: false };
  }

  /** نشانی خوانا برای پیام فروشنده؛ فیلدهای خالی حذف می‌شوند. */
  static addressLines(order: {
    province: string; city: string; street: string; alley: string;
    plaque: string; unit: string; postalCode: string; address: string;
  }): string {
    if (!order.province && !order.city && !order.street) return order.address || '—';
    const lines = [
      [order.province, order.city].filter(Boolean).join('، '),
      order.street,
      order.alley && order.alley !== 'ندارد' ? `کوچه ${order.alley}` : '',
      [order.plaque ? `پلاک ${order.plaque}` : '', order.unit && order.unit !== 'ندارد' ? `واحد ${order.unit}` : ''].filter(Boolean).join('، '),
      order.postalCode ? `کد پستی ${order.postalCode}` : '',
    ].filter(Boolean);
    return lines.join('\n');
  }

  /** پیام کامل سفارش برای فروشنده؛ از پنل هم قابل بازخوانی است. */
  async notifySeller(orderId: string) {
    const order = await this.db.order.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!order) return;
    await this.telegram.notifyOwner(order.shopId, [
      `🧾 سفارش پرداخت‌شده ${order.code}`,
      order.items.map(item => `• ${item.title}${item.spec ? ` (${item.spec})` : ''} × ${item.quantity.toLocaleString('fa-IR')} — ${toman(item.price * item.quantity)}`).join('\n'),
      `مبلغ کل: ${toman(order.total)}`,
      '',
      `👤 گیرنده: ${order.customerName}`,
      `📱 موبایل: ${order.customerPhone}`,
      '📍 نشانی:',
      OrdersService.addressLines(order),
      order.note ? `📝 یادداشت: ${order.note}` : '',
      '',
      'برای تغییر وضعیت (ارسال شد/تحویل) به پنل → سفارش‌ها بروید.',
      '💬 برای پاسخ به مشتری، روی همین پیام «پاسخ» بزنید.',
    ].filter(Boolean).join('\n'));
  }

  // ------------------------------------------------------------------ لغو/انقضا
  async cancel(shopId: string, orderId: string, reason = 'seller') {
    const cancelled = await this.db.$transaction(async tx => {
      const order = await tx.order.findFirst({ where: { shopId, id: orderId }, include: { items: true } });
      if (!order) throw new NotFoundException('سفارش پیدا نشد.');
      if (order.status === OrderStatus.CANCELLED) return { order, changed: false };
      const beforeShipping = order.status === OrderStatus.PAID || order.status === OrderStatus.PREPARING;
      if (order.status !== OrderStatus.AWAITING_PAYMENT && !(reason === 'seller' && beforeShipping)) {
        throw new ConflictException('این سفارش در این وضعیت قابل لغو نیست.');
      }

      const updated = await tx.order.update({
        where: { id: order.id, shopId, status: order.status },
        data: { status: OrderStatus.CANCELLED, cancelledReason: reason },
        include: { items: true },
      }).catch(statusConflict);

      // موجودی رزرو‌شده برمی‌گردد؛ سفارش پرداخت‌شده هم لغو می‌شود ولی فروشنده
      // باید بداند که پول باید مرجوع شود (در پیام آمده).
      for (const item of order.items) {
        if (!item.variantId) continue;
        await tx.variant.updateMany({
          where: { shopId, id: item.variantId },
          data: { stock: { increment: item.quantity }, stockUpdatedAt: new Date() },
        });
        await tx.stockMovement.create({
          data: { shopId, variantId: item.variantId, delta: item.quantity, reason: 'order_cancel', actorId: SHOP_ACTOR },
        });
      }

      return { order: updated, changed: true };
    });

    // لغو سفارش موجودی را برمی‌گرداند؛ اگر مشتری منتظر شارژ همان محصول بود، خبر شود.
    if (cancelled.changed) {
      for (const item of cancelled.order.items) {
        if (item.variantId) void this.notifyRestockForVariant(shopId, item.variantId);
      }
    }

    if (cancelled.changed) {
      this.audit.record({
        action: 'order.cancel',
        entity: 'order',
        entityId: cancelled.order.id,
        shopId,
        meta: { code: cancelled.order.code, reason },
      });
      this.notifyCustomer(cancelled.order, [
        `سفارش ${cancelled.order.code} لغو شد.`,
        orderItems(cancelled.order.items),
        'اگر پرداختی انجام داده‌اید، فروشنده مرجوع می‌کند.',
      ].join('\n'));
    }
    return cancelled.order;
  }

  /** سفارش‌های پرداخت‌نشده‌ی قدیمی؛ موجودی‌شان برنمی‌گردد به فروشنده‌ی حریص نمی‌رسد. */
  async expireStale(shopId: string) {
    const cutoff = new Date(Date.now() - ORDER_EXPIRY_HOURS * 60 * 60 * 1000);
    const stale = await this.db.order.findMany({
      where: { shopId, status: OrderStatus.AWAITING_PAYMENT, createdAt: { lt: cutoff } },
      select: { id: true },
      take: 50,
    });
    for (const order of stale) {
      try {
        await this.cancel(shopId, order.id, 'expired');
      } catch (error) {
        this.logger.warn(`expire ${order.id}: ${String(error)}`);
      }
    }
    return stale.length;
  }

  // ------------------------------------------------------------------ پنل
  async list(shopId: string, query: { status?: OrderStatus; limit?: number; after?: string; q?: string } = {}) {
    const where: Prisma.OrderWhereInput = { shopId, status: query.status };
    if (query.q) {
      // Treat LIKE metacharacters as literal input. Match localized digits and common keyboard variants.
      const term = latinDigits(query.q).replace(/[\\%_]/g, char => '\\' + char);
      const variants = new Set([term, term.replace(/ي/g, 'ی').replace(/ك/g, 'ک'),
        term.replace(/ی/g, 'ي').replace(/ک/g, 'ك'), term.replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d])]);
      where.OR = [{ customerPhone: { contains: localMobile(query.q) ?? term } }];
      for (const contains of variants) {
        const match = { contains, mode: Prisma.QueryMode.insensitive };
        where.OR.push({ code: match }, { customerName: match }, { items: { some: { title: match } } });
      }
    }
    const orders = await this.db.order.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...(query.after ? { cursor: { shopId_id: { shopId, id: query.after } }, skip: 1 } : {}),
      take: Math.min(Math.max(query.limit ?? 50, 1), 200),
      include: { items: true },
    });
    return orders.map(order => ({
      ...order,
      itemsCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
    }));
  }

  /** سفارش‌های یک چت تلگرام؛ برای دستور /orders. */
  listForChat(shopId: string, chatId: string, limit = 5) {
    return this.db.order.findMany({
      where: { shopId, chatId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: { items: true },
    });
  }

  async detail(shopId: string, id: string) {
    const order = await this.db.order.findFirst({ where: { shopId, id }, include: { items: true } });
    if (!order) throw new NotFoundException('سفارش پیدا نشد.');
    return order;
  }

  /** برای کارت داشبورد. */
  async summary(shopId: string) {
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [groups, paidToday, cancelledLast24h, recent] = await Promise.all([
      this.db.order.groupBy({ by: ['status'], where: { shopId }, _count: { _all: true } }),
      this.db.order.aggregate({
        where: { shopId, status: { in: PAID_ORDER_STATUSES }, paidAt: { gte: dayAgo } },
        _sum: { total: true },
        _count: true,
      }),
      // لغوشده‌ها: هم مجموع (برای این‌که فروشنده حجم لغو را ببیند) و هم ۲۴ ساعت
      // گذشته (برای این‌که اگر امروز چند سفارش لغو شده، فوراً به چشم بیاید).
      this.db.order.count({ where: { shopId, status: OrderStatus.CANCELLED, createdAt: { gte: dayAgo } } }),
      this.db.order.findMany({
        where: { shopId, status: { in: [OrderStatus.PAID, OrderStatus.PREPARING, OrderStatus.SHIPPED] } },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: { id: true, code: true, total: true, status: true, customerName: true, createdAt: true },
      }),
    ]);
    const counts = Object.fromEntries(groups.map(row => [row.status, row._count._all]));
    return {
      counts,
      awaitingPayment: counts.AWAITING_PAYMENT ?? 0,
      paidLast24h: paidToday._count,
      revenueLast24h: paidToday._sum.total ?? 0,
      cancelled: counts.CANCELLED ?? 0,
      cancelledLast24h,
      recent,
    };
  }

  // ------------------------------------------------------------------ گفتگو
  /** پیام‌های این سفارش/چت برای نمایش در پنل. */
  async messages(shopId: string, orderId: string) {
    const order = await this.db.order.findFirst({ where: { shopId, id: orderId }, select: { chatId: true } });
    if (!order) throw new NotFoundException('سفارش پیدا نشد.');
    if (!order.chatId) return [];
    return this.db.chatMessage.findMany({
      where: { shopId, chatId: order.chatId },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
  }

  /**
   * پیام فروشنده به مشتری از داخل پنل.
   *
   * همان مسیر بات را استفاده می‌کند (`deliverSellerMessage`) تا رفتار، تاریخچه و
   * audit در هر دو کانال یکسان باشد و پیام در تاریخچه‌ی گفتگو بنشیند.
   */
  async sendMessage(shopId: string, orderId: string, text: string, replyToId?: string) {
    const body = text.trim();
    if (!body) throw new BadRequestException('متن پیام خالی است.');
    if (body.length > 2000) throw new BadRequestException('متن پیام طولانی است (حداکثر ۲۰۰۰ کاراکتر).');

    const order = await this.db.order.findFirst({ where: { shopId, id: orderId }, select: { id: true, code: true, chatId: true } });
    if (!order) throw new NotFoundException('سفارش پیدا نشد.');
    if (!order.chatId) throw new ConflictException('این سفارش به گفت‌وگوی مشتری وصل نیست.');
    if (!order.chatId.includes(':') && !this.telegram.configured) throw new ConflictException('بات تلگرام روی سرور پیکربندی نشده است.');

    // ریپلای: پیام مرجع باید از همان گفتگو باشد؛ وگرنه نقل‌قول بی‌معنا می‌شود.
    let reply: { id: string; text: string; from: 'in' | 'out' } | null = null;
    if (replyToId) {
      const source = await this.db.chatMessage.findFirst({
        where: { shopId, chatId: order.chatId, id: replyToId },
        select: { id: true, text: true, direction: true },
      });
      if (!source) throw new NotFoundException('پیامی که می‌خواهید به آن پاسخ دهید پیدا نشد.');
      reply = { id: source.id, text: source.text, from: source.direction === 'in' ? 'in' : 'out' };
    }

    const sent = await this.telegram.deliverSellerMessage({ shopId }, order.chatId, body, undefined, order.id, reply);
    if (!sent) throw new ConflictException('ارسال پیام ناموفق بود. ممکن است مشتری بات را بلاک کرده باشد.');
    return this.messages(shopId, orderId);
  }

  /**
   * اگر این واریانت موجود شده باشد، به منتظرانِ محصولش خبر می‌دهد.
   * عمداً fire-and-forget است: اعلان نباید لغو سفارش یا ثبت آن را کند/خراب کند.
   */
  private async notifyRestockForVariant(shopId: string, variantId: string) {
    try {
      const variant = await this.db.variant.findFirst({
        where: { shopId, id: variantId },
        select: { productId: true, stock: true },
      });
      if (!variant || variant.stock <= 0) return;
      await this.telegram.notifyRestock(shopId, variant.productId);
    } catch (error) {
      this.logger.warn(`restock notify failed: ${String(error)}`);
    }
  }

  /**
   * تأیید تحویل از طرف مشتری.
   *
   * چرا از سمت سرور و با تاریخچه: مشتری در چت می‌نویسد «تحویل گرفتم»؛ درست است
   * که همان لحظه وضعیت به COMPLETED برود و فروشنده هم خبردار شود — نه اینکه
   * منتظر بماند تا کسی در پنل دکمه را بزند.
   *
   * فقط آخرین سفارش «ارسال‌شده»ی همان چت انتخاب می‌شود؛ اگر چنین سفارشی نباشد
   * `null` برمی‌گردد و هیچ چیز تغییر نمی‌کند (تأیید بی‌مبنا، وضعیت را عوض نمی‌کند).
   */
  async confirmDeliveryByCustomer(shopId: string, chatId: string) {
    const order = await this.db.order.findFirst({
      where: { shopId, chatId, status: OrderStatus.SHIPPED },
      orderBy: { createdAt: 'desc' },
      select: { id: true, code: true, status: true, chatId: true, customerName: true },
    });
    if (!order) return null;

    const updated = await this.db.order.update({
      where: { id: order.id },
      data: { status: OrderStatus.COMPLETED },
      include: { items: true },
    });
    this.audit.record({
      action: 'order.delivery_confirmed',
      entity: 'order', entityId: order.id, shopId,
      meta: { code: order.code, from: order.status, to: OrderStatus.COMPLETED, by: 'customer' },
    });

    // اعلان برای فروشنده: این تغییر را مشتری زده، نه پنل؛ باید بداند.
    void this.telegram.notifyOwner(shopId, [
      `✅ <b>مشتری تحویل سفارش را تأیید کرد</b>`,
      `سفارش ${order.code} — ${order.customerName || 'مشتری'}`,
      `وضعیت به «تحویل‌شده» تغییر کرد.`,
    ].join('\n')).catch(() => undefined);
    this.realtime.emitShop(shopId, 'order', { id: order.id, code: order.code, status: OrderStatus.COMPLETED, reason: 'delivery_confirmed' });
    this.realtime.emitAdmin('order', { shopId, status: OrderStatus.COMPLETED });
    return updated;
  }

  private notifyCustomer(order: { shopId: string; chatId: string | null }, text: string) {
    if (!order.chatId) return;
    const delivery = order.chatId.startsWith('ig:')
      ? this.instagram.sendOrderConfirmation(order.shopId, order.chatId, text)
      : this.telegram.sendTo(order.chatId, text);
    void delivery.catch(() => this.logger.warn('Customer order notification failed'));
  }

  /** تغییر وضعیت توسط فروشنده: PAID → PREPARING → SHIPPED → COMPLETED. */
  async setStatus(shopId: string, orderId: string, status: OrderStatus) {
    const order = await this.db.order.findFirst({ where: { shopId, id: orderId }, select: { id: true, status: true, code: true, chatId: true } });
    if (!order) throw new NotFoundException('سفارش پیدا نشد.');
    if (status === OrderStatus.CANCELLED) return this.cancel(shopId, orderId, 'seller');

    const allowed: Partial<Record<OrderStatus, OrderStatus[]>> = {
      // Clients that already ship directly from PAID can still do so.
      [OrderStatus.PAID]: [OrderStatus.PREPARING, OrderStatus.SHIPPED],
      [OrderStatus.PREPARING]: [OrderStatus.SHIPPED],
      [OrderStatus.SHIPPED]: [OrderStatus.COMPLETED],
    };
    if (!(allowed[order.status] ?? []).includes(status)) {
      throw new ConflictException('این تغییر وضعیت مجاز نیست.');
    }

    const updated = await this.db.order.update({
      where: { id: orderId, shopId, status: order.status },
      data: { status },
      include: { items: true },
    }).catch(statusConflict);
    this.audit.record({
      action: 'order.status',
      entity: 'order',
      entityId: orderId,
      shopId,
      meta: { code: order.code, from: order.status, to: status },
    });
    this.realtime.emitShop(shopId, 'order', { id: orderId, code: order.code, status, reason: 'seller' });
    this.realtime.emitAdmin('order', { shopId, status });
    if (status === OrderStatus.SHIPPED || status === OrderStatus.COMPLETED) {
      const title = status === OrderStatus.SHIPPED
        ? `📦 سفارش ${order.code} ارسال شد.`
        : `✅ سفارش ${order.code} تحویل شد. ممنون از خریدتان.`;
      this.notifyCustomer(updated, [title, orderItems(updated.items)].join('\n'));
    }
    return updated;
  }
}

/**
 * رزرو/برگشت موجودی خودکار است (مشتری در تلگرام، نه کاربر پنل). `actorId` در
 * StockMovement کلید خارجی به User ندارد، پس یک شناسه‌ی ثابت «سیستم» می‌گذاریم؛
 * در تاریخچه‌ی موجودی با همین مقدار قابل تشخیص است.
 */
const SHOP_ACTOR = '00000000-0000-0000-0000-000000000000';

function statusConflict(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
    throw new ConflictException('وضعیت سفارش تغییر کرده است. فهرست را به‌روز کنید.');
  }
  throw error;
}
