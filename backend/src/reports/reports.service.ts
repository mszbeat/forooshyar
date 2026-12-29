import { Injectable } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { PAID_ORDER_STATUSES } from '../orders/status';

const DAY = 24 * 60 * 60 * 1000;
const LOW_STOCK_THRESHOLD = 3;
const STALE_AFTER_DAYS = 14;

export type SalesPoint = { date: string; units: number; revenue: number };

@Injectable()
export class ReportsService {
  constructor(private readonly db: PrismaService) {}

  /** Dashboard aggregate. Every number is derived from PostgreSQL; nothing is estimated. */
  async summary(shopId: string) {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekStart = new Date(startOfToday.getTime() - 6 * DAY);
    const staleBefore = new Date(now.getTime() - STALE_AFTER_DAYS * DAY);

    /**
     * «فروش» از دو منبع ساخته می‌شود، چون در این سامانه دو نوع فروش داریم:
     *   ۱) سفارشی که مشتری در تلگرام داده و پرداخت کرده → جدول `Order`.
     *   ۲) فروش دستیِ فروشنده از پنل (`catalog.sell`) → حرکت موجودی با دلیل `sale`.
     *
     * باگ گزارش‌شده: قبلاً فقط منبع دوم شمرده می‌شد و سفارش‌های واقعی — همان‌هایی
     * که مشتری پولش را داده — در «فروش امروز» و نمودار هفته دیده نمی‌شدند؛ چون
     * ثبت سفارش، حرکت موجودی را با دلیل `order` می‌نویسد نه `sale`.
     *
     * مبنا برای تاریخِ فروش، `paidAt` است (لحظه‌ی پرداخت) و اگر نبود `createdAt`؛
     * سفارش‌های لغوشده و پرداخت‌نشده هیچ‌وقت شمرده نمی‌شوند.
     */
    const [products, variants, orderSales, manualSales, recent] = await Promise.all([
      this.db.product.findMany({ where: { shopId }, select: { id: true, active: true, createdAt: true } }),
      this.db.variant.findMany({ where: { shopId }, select: { id: true, price: true, stock: true, active: true, stockUpdatedAt: true, productId: true } }),
      this.db.order.findMany({
        where: {
          shopId,
          status: { in: PAID_ORDER_STATUSES },
        },
        select: { total: true, paidAt: true, createdAt: true, items: { select: { quantity: true } } },
      }),
      this.db.stockMovement.findMany({ where: { shopId, reason: 'sale', createdAt: { gte: weekStart } }, select: { delta: true, createdAt: true, variant: { select: { price: true } } } }),
      this.recentMovements(shopId, 8),
    ]);

    const activeVariants = variants.filter(variant => variant.active);
    const activeProductIds = new Set(products.filter(product => product.active).map(product => product.id));
    const sellable = activeVariants.filter(variant => activeProductIds.has(variant.productId));

    const totalStock = sellable.reduce((sum, variant) => sum + variant.stock, 0);
    const outOfStock = sellable.filter(variant => variant.stock === 0).length;
    const lowStock = sellable.filter(variant => variant.stock > 0 && variant.stock <= LOW_STOCK_THRESHOLD).length;
    const stale = sellable.filter(variant => variant.stock > 0 && variant.stockUpdatedAt < staleBefore).length;
    const inventoryValue = sellable.reduce((sum, variant) => sum + variant.stock * variant.price, 0);

    const series: SalesPoint[] = [];
    for (let index = 6; index >= 0; index -= 1) {
      const dayStart = new Date(startOfToday.getTime() - index * DAY);
      series.push({ date: dayStart.toISOString().slice(0, 10), units: 0, revenue: 0 });
    }
    const seriesIndex = new Map(series.map(point => [point.date, point]));
    let unitsToday = 0;
    let revenueToday = 0;

    /** یک روز فروش را هم روی نمودار هفته و هم روی «امروز» اضافه می‌کند. */
    const addSale = (at: Date, units: number, revenue: number) => {
      const key = new Date(at.getFullYear(), at.getMonth(), at.getDate()).toISOString().slice(0, 10);
      const point = seriesIndex.get(key);
      if (point) { point.units += units; point.revenue += revenue; }
      if (at >= startOfToday) { unitsToday += units; revenueToday += revenue; }
    };

    // ۱) سفارش‌های پرداخت‌شده
    for (const order of orderSales) {
      const at = order.paidAt ?? order.createdAt;
      const units = order.items.reduce((sum, item) => sum + item.quantity, 0);
      if (units > 0) addSale(at, units, order.total);
    }
    // ۲) فروش دستی از پنل (`catalog.sell`)
    for (const movement of manualSales) {
      const units = -movement.delta;
      addSale(movement.createdAt, units, units * movement.variant.price);
    }
    const unitsWeek = series.reduce((sum, point) => sum + point.units, 0);
    const revenueWeek = series.reduce((sum, point) => sum + point.revenue, 0);

    return {
      products: { total: products.length, active: products.filter(product => product.active).length },
      variants: { total: sellable.length, outOfStock, lowStock, stale },
      inventory: { totalStock, value: inventoryValue, lowStockThreshold: LOW_STOCK_THRESHOLD },
      sales: { today: { units: unitsToday, revenue: revenueToday }, week: { units: unitsWeek, revenue: revenueWeek }, series },
      recent,
    };
  }

  /** Cross-shop movement feed for the dashboard activity list. */
  recentMovements(shopId: string, take = 20) {
    return this.db.stockMovement.findMany({
      where: { shopId },
      orderBy: { createdAt: 'desc' },
      take,
      select: {
        id: true, delta: true, reason: true, createdAt: true,
        variant: { select: { id: true, size: true, color: true, price: true, product: { select: { id: true, title: true } } } },
      },
    });
  }


  /**
   * اعلان‌های پنل (زنگ بالای صفحه).
   *
   * همه از دیتابیس ساخته می‌شوند — هیچ اعلان نمایشی/ساختگی وجود ندارد:
   *  - سفارش در انتظار پرداخت یا پرداخت‌شده‌ی تازه
   *  - آخرین پیامِ هر گفتگو اگر از سمت مشتری باشد (یعنی فروشنده جواب نداده)
   *  - موجودی تمام‌شده یا رو به اتمام
   */
  async notifications(shopId: string, take = 12) {
    const now = new Date();
    const since = new Date(now.getTime() - 14 * DAY);

    const [orders, conversations, lowStock, waiting] = await Promise.all([
      this.db.order.findMany({
        where: { shopId, status: { in: [OrderStatus.AWAITING_PAYMENT, OrderStatus.PAID, OrderStatus.PREPARING] } },
        orderBy: { createdAt: 'desc' },
        take: 6,
        select: { id: true, code: true, total: true, status: true, customerName: true, createdAt: true },
      }),
      this.db.chatMessage.findMany({
        where: { shopId, createdAt: { gte: since }, NOT:{text:{startsWith:'[button] '}} },
        orderBy: { createdAt: 'desc' },
        take: 60,
        select: { id: true, chatId: true, direction: true, text: true, createdAt: true },
      }),
      this.attention(shopId, 5),
      // مشتریانی که «اگر موجود شد خبرم کن» زده‌اند و هنوز خبر نگرفته‌اند.
      this.db.stockAlert.groupBy({
        by: ['productId'],
        where: { shopId, notifiedAt: null },
        _count: { _all: true },
      }),
    ]);

    type Item = {
      id: string; kind: 'order' | 'message' | 'stock' | 'waitlist';
      title: string; body: string; at: string; href: string; tone: 'brand' | 'amber' | 'danger';
    };
    const items: Item[] = [];

    for (const order of orders) {
      const awaiting = order.status === OrderStatus.AWAITING_PAYMENT;
      items.push({
        id: `order:${order.id}`,
        kind: 'order',
        title: order.status === OrderStatus.PREPARING
          ? `سفارش ${order.code} در حال آماده‌سازی است`
          : awaiting ? `سفارش ${order.code} منتظر پرداخت است` : `پرداخت سفارش ${order.code} انجام شد`,
        body: `${order.customerName || 'مشتری'} · ${order.total.toLocaleString('fa-IR')} تومان`,
        at: order.createdAt.toISOString(),
        // پیوند مستقیم به همان سفارش؛ پنل آن را هایلایت و اسکرول می‌کند.
        href: `/app/orders?order=${order.id}`,
        tone: awaiting ? 'amber' : 'brand',
      });
    }

    // فقط **آخرین** پیام هر گفتگو مهم است؛ اگر مشتری جواب نگرفته، اعلان می‌شود.
    const seen = new Set<string>();
    for (const message of conversations) {
      if (seen.has(message.chatId)) continue;
      seen.add(message.chatId);
      if (message.direction !== 'in') continue;
      items.push({
        id: `msg:${message.id}`,
        kind: 'message',
        title: 'پیام بی‌پاسخ مشتری',
        body: message.text.slice(0, 90),
        at: message.createdAt.toISOString(),
        // گفتگوی همان مشتری، اسکرول‌شده روی همان پیام.
        href: `/app/conversations?chat=${encodeURIComponent(message.chatId)}&msg=${message.id}`,
        tone: 'brand',
      });
    }

    for (const variant of lowStock) {
      items.push({
        id: `stock:${variant.id}`,
        kind: 'stock',
        title: variant.stock === 0 ? 'موجودی تمام شد' : `فقط ${variant.stock.toLocaleString('fa-IR')} عدد مانده`,
        body: [variant.product.title, variant.size ? `سایز ${variant.size}` : '', variant.color ? `رنگ ${variant.color}` : ''].filter(Boolean).join(' · '),
        at: variant.stockUpdatedAt.toISOString(),
        href: `/app/products?product=${variant.product.id}`,
        tone: variant.stock === 0 ? 'danger' : 'amber',
      });
    }

    if (waiting.length > 0) {
      const titles = await this.db.product.findMany({
        where: { shopId, id: { in: waiting.map(row => row.productId) } },
        select: { id: true, title: true },
      });
      const byId = new Map(titles.map(row => [row.id, row.title]));
      for (const row of waiting) {
        const count = row._count._all;
        if (!count) continue;
        items.push({
          id: `wait:${row.productId}`,
          kind: 'waitlist',
          title: `${count.toLocaleString('fa-IR')} مشتری منتظر شارژ`,
          body: byId.get(row.productId) ?? 'محصول',
          at: now.toISOString(),
          href: `/app/products?product=${row.productId}`,
          tone: 'amber',
        });
      }
    }

    items.sort((a, b) => (a.at < b.at ? 1 : -1));
    return { items: items.slice(0, take), total: items.length, generatedAt: now.toISOString() };
  }

  /** Variants that need attention: out of stock, running low or stale. */
  async attention(shopId: string, take = 10) {
    const staleBefore = new Date(Date.now() - STALE_AFTER_DAYS * DAY);
    const rows = await this.db.variant.findMany({
      where: { shopId, active: true, product: { active: true }, OR: [{ stock: { lte: LOW_STOCK_THRESHOLD } }, { stockUpdatedAt: { lt: staleBefore } }] },
      orderBy: [{ stock: 'asc' }, { stockUpdatedAt: 'asc' }],
      take,
      select: { id: true, size: true, color: true, price: true, stock: true, stockUpdatedAt: true, product: { select: { id: true, title: true } } },
    });
    return rows.map(row => ({
      ...row,
      severity: row.stock === 0 ? 'out' : row.stock <= LOW_STOCK_THRESHOLD ? 'low' : 'stale',
    }));
  }
}
