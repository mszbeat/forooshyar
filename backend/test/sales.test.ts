import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { ReportsService } from '../src/reports/reports.service';
import type { PrismaService } from '../src/database/prisma.service';

/**
 * رگرسیون «فروش امروز».
 *
 * باگ گزارش‌شده: مشتری دو سفارش داده و پولش را پرداخت کرده بود، ولی کارت
 * «فروش امروز» داشبورد صفر می‌ماند. علتش این بود که گزارش‌ها فقط حرکت‌های
 * موجودی با دلیل `sale` (فروش دستی از پنل) را می‌شمردند؛ ثبت سفارش حرکت را
 * با دلیل `order` می‌نویسد، پس فروش واقعی هیچ‌وقت شمرده نمی‌شد.
 *
 * این تست فقط با دیتابیس واقعی اجرا می‌شود (TEST_DATABASE_URL)؛ بدون آن
 * رد می‌شود تا اجرای عادی `npm test` به PostgreSQL نیاز نداشته باشد.
 */
const databaseUrl = process.env.TEST_DATABASE_URL;

test('reports: «فروش امروز» سفارش‌های پرداخت‌شده را می‌شمارد و لغوشده‌ها را نه', { skip: !databaseUrl, timeout: 60000 }, async () => {
  const db = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
  const run = randomUUID();

  const user = await db.user.create({
    data: { email: `sales-${run}@example.com`, passwordHash: 'not-used-in-this-test' },
  });
  const shop = await db.shop.create({
    data: { ownerId: user.id, name: `فروشگاه آزمون ${run}` },
  });

  try {
    const product = await db.product.create({
      data: { shopId: shop.id, title: 'مانتو آزمون', category: 'مانتو', description: '' },
    });
    const variant = await db.variant.create({
      data: { shopId: shop.id, productId: product.id, size: 'M', color: 'کرم', price: 1_000_000, stock: 50, sku: `T-${run}` },
    });

    const now = new Date();
    const makeOrder = (code: string, status: 'PAID' | 'CANCELLED' | 'AWAITING_PAYMENT', quantity: number, paidAt: Date | null) =>
      db.order.create({
        data: {
          shopId: shop.id,
          code,
          status: status as any,
          customerName: 'مشتری آزمون',
          customerPhone: '09120000000',
          total: quantity * 1_000_000,
          paidAt,
          items: { create: [{ shopId: shop.id, variantId: variant.id, title: product.title, spec: 'M · کرم', price: 1_000_000, quantity }] },
        },
      });

    // ۲ عدد پرداخت‌شده‌ی امروز → باید ۲ عدد و ۲٬۰۰۰٬۰۰۰ تومان شمرده شود.
    const paid = await makeOrder(`PAID-${run}`, 'PAID', 2, now);
    // سفارش لغوشده‌ی امروز → نباید شمرده شود.
    await makeOrder(`CANCEL-${run}`, 'CANCELLED', 5, null);
    // سفارش پرداخت‌نشده‌ی امروز → نباید شمرده شود.
    await makeOrder(`WAIT-${run}`, 'AWAITING_PAYMENT', 7, null);

    // فروش دستی از پنل (حرکت موجودی با دلیل sale) → ۱ عدد و ۱٬۰۰۰٬۰۰۰ تومان.
    await db.stockMovement.create({
      data: { shopId: shop.id, variantId: variant.id, delta: -1, reason: 'sale', actorId: user.id },
    });

    const reports = new ReportsService(db as unknown as PrismaService);
    const summary = await reports.summary(shop.id);

    assert.equal(summary.sales.today.units, 3, '۲ عدد سفارش + ۱ عدد فروش دستی');
    assert.equal(summary.sales.today.revenue, 3_000_000, '۲٬۰۰۰٬۰۰۰ سفارش + ۱٬۰۰۰٬۰۰۰ فروش دستی');

    const last = summary.sales.series.at(-1)!;
    assert.equal(last.units, 3, 'نمودار هفته هم باید همین فروش امروز را نشان دهد');
    assert.equal(last.revenue, 3_000_000);
    await db.order.update({ where: { id: paid.id }, data: { status: 'PREPARING' } });
    assert.deepEqual((await reports.summary(shop.id)).sales.today, summary.sales.today);
  } finally {
    // پاک‌سازی: همه‌ی داده‌ی آزمون با حذف فروشگاه می‌رود.
    await db.order.deleteMany({ where: { shopId: shop.id } });
    await db.stockMovement.deleteMany({ where: { shopId: shop.id } });
    await db.variant.deleteMany({ where: { shopId: shop.id } });
    await db.product.deleteMany({ where: { shopId: shop.id } });
    await db.shop.delete({ where: { id: shop.id } });
    await db.user.delete({ where: { id: user.id } });
    await db.$disconnect();
  }
});

test('sales use Tehran midnight, compare adjacent weeks and limit both database reads', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-29T20:45:00Z') });
  const period = { gte: new Date('2026-12-16T20:30:00Z'), lte: new Date() };
  const sale = (time: string, total: number) => ({
    paidAt: new Date(time), createdAt: new Date('2026-10-10'), total, items: [{ quantity: 1 }],
  });
  const db = {
    product: { findMany: () => [] },
    variant: { findMany: ({ where }: any) => {
      assert.deepEqual(where.product, { active: true, type: 'PRODUCT' });
      return [];
    } },
    order: { findMany: ({ where }: any) => {
      assert.equal(where.shopId, 'test');
      assert.deepEqual(where.OR, [{ paidAt: period }, { paidAt: null, createdAt: period }]);
      return [
        sale('2026-12-29T20:30:00Z', 500),
        sale('2026-12-29T20:29:59Z', 300),
        sale('2026-12-23T20:29:59Z', 400),
        { ...sale('2026-12-25', 200), paidAt: null, createdAt: new Date('2026-12-23T20:30:00Z') },
      ];
    } },
    stockMovement: { findMany: ({ where }: any) => {
      if (!where.reason) return [];
      assert.deepEqual(where.createdAt, period);
      return [{ createdAt: new Date(), delta: -2, variant: { price: 80 } }];
    } },
  };
  const { sales } = await new ReportsService(db as unknown as PrismaService).summary('test');
  assert.equal(sales.series.length, 7);
  assert.equal(sales.series[6].date, '2026-12-30');
  assert.deepEqual(sales.today, { units: 3, revenue: 660 });
  assert.deepEqual(sales.week, { units: 5, revenue: 1160 });
  assert.deepEqual(sales.previousWeek, { units: 1, revenue: 400 });
});
