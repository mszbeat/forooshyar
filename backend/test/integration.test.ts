import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import ExcelJS from 'exceljs';

const databaseUrl = process.env.TEST_DATABASE_URL;
test('real PostgreSQL: auth, tenant isolation, fulfillment and concurrent stock ledger', { skip: !databaseUrl, timeout: 60000 }, async () => {
  const server = createServer();
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  await new Promise<void>(resolve => server.close(() => resolve()));
  const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const run = randomUUID();
  const emails = [`a-${run}@example.com`, `b-${run}@example.com`];
  const child = spawn(process.execPath, ['dist/main.js'], { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: databaseUrl!, DB_HOST: '', DB_PORT: '', DB_USERNAME: '', DB_PASSWORD: '', DB_NAME: '', JWT_SECRET: 'test-only-secret-at-least-32-characters-long', CHANNEL_TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'), CACHE_ENABLED: 'false', CORS_ORIGINS: 'https://panel.example.com', PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  child.stdout.on('data', data => { logs += data.toString(); });
  child.stderr.on('data', data => { logs += data.toString(); });
  const base = `http://127.0.0.1:${port}`;
  const request = async (path: string, method = 'GET', body?: unknown, token?: string, extraHeaders: Record<string,string> = {}) => {
    const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extraHeaders }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, data: await res.json() as any };
  };
  try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
      try { if ((await request('/health')).status === 200) { ready = true; break; } } catch { /* starting */ }
      if (child.exitCode !== null) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(ready, `API did not start: ${logs}`);
    const preflight = await fetch(base + '/products', { method: 'OPTIONS', headers: { Origin: 'https://panel.example.com', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' } });
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://panel.example.com');
    const rejectedOrigin = await fetch(base + '/health', { headers: { Origin: 'https://evil.example.com' } });
    assert.equal(rejectedOrigin.headers.get('access-control-allow-origin'), null);
    const register = async (email: string) => request('/auth/register', 'POST', { email, password: 'long-test-password', shopName: 'فروشگاه آزمایشی' });
    const a = await register(emails[0]); const b = await register(emails[1]);
    assert.equal(a.status, 201); assert.equal(b.status, 201);
    const tokenA = a.data.accessToken as string; const tokenB = b.data.accessToken as string;
    const owner = await db.user.findUniqueOrThrow({ where: { email: emails[0] }, include: { shop: true } });
    const paid = await db.order.create({
      data: { shopId: owner.shop!.id, code: randomUUID(), total: 12000, paidAt: new Date(), status: 'PAID' },
    });
    const move = (status: string, token = tokenA) => request(`/orders/${paid.id}/status`, 'POST', { status }, token);
    assert.equal((await move('PREPARING', tokenB)).status, 404);
    assert.equal((await move('COMPLETED')).status, 409);
    const preparing = await move('PREPARING');
    assert.equal(preparing.status, 201);
    assert.equal(preparing.data.status, 'PREPARING');
    const summary = await request('/orders/summary', 'GET', undefined, tokenA);
    assert.equal(summary.data.counts.PREPARING, 1);
    assert.equal(summary.data.paidLast24h, 1);
    assert.equal(summary.data.revenueLast24h, paid.total);
    assert.equal(summary.data.recent[0].status, 'PREPARING');
    assert.equal((await move('PAID')).status, 409);
    assert.equal((await move('SHIPPED')).data.status, 'SHIPPED');
    assert.equal((await move('CANCELLED')).status, 409);
    assert.equal((await move('COMPLETED')).data.status, 'COMPLETED');
    assert.equal((await move('PREPARING')).status, 409);

    const direct = await db.order.create({
      data: { shopId: owner.shop!.id, code: randomUUID(), total: 5000, paidAt: new Date(), status: 'PAID' },
    });
    await db.order.update({ where: { id: direct.id }, data: { customerPhone: '09123456789', customerName: 'کیان' } });
    const first = await request('/orders?limit=1', 'GET', undefined, tokenA);
    assert.equal(first.data[0].id, direct.id);
    const second = await request('/orders?limit=1&after=' + direct.id, 'GET', undefined, tokenA);
    assert.equal(second.data[0].id, paid.id);
    for (const q of ['كيان', '۰۹۱۲ ۳۴۵ ۶۷۸۹']) {
      const url = '/orders?status=PAID&q=' + encodeURIComponent(q);
      assert.equal((await request(url, 'GET', undefined, tokenA)).data[0].id, direct.id);
      assert.deepEqual((await request(url, 'GET', undefined, tokenB)).data, []);
    }
    const ship = () => request(`/orders/${direct.id}/status`, 'POST', { status: 'SHIPPED' }, tokenA);
    const concurrent = await Promise.all([ship(), ship()]);
    assert.deepEqual(concurrent.map(result => result.status).sort(), [201, 409]);

    assert.equal((await request('/auth/login', 'POST', { email: emails[0], password: 'incorrect-password' })).status, 401);
    assert.equal((await request('/products')).status, 401);
    const product = await request('/products', 'POST', { title: 'مانتو آبی' }, tokenA);
    assert.equal(product.status, 201);
    const id = product.data.id as string;
    assert.equal((await request(`/products/${id}`, 'GET', undefined, tokenB)).status, 404);
    assert.equal((await request(`/products/${id}/variants`, 'POST', { price: 100, stock: 5 }, tokenB)).status, 404);
    assert.equal((await request('/products', 'GET', undefined, tokenB)).data.length, 0);
    const variant = await request(`/products/${id}/variants`, 'POST', { price: 1250000, stock: 5, size: '۴۰' }, tokenA);
    assert.equal(variant.status, 201);
    const variantId = variant.data.id as string;
    const previewA = await request('/bot/preview', 'POST', { message: 'قیمت مانتو آبی چنده؟' }, tokenA);
    const previewB = await request('/bot/preview', 'POST', { message: 'قیمت مانتو آبی چنده؟' }, tokenB);
    assert.equal(previewA.status, 201);
    assert.match(previewA.data.text, /۱٬۲۵۰٬۰۰۰/);
    assert.equal(previewB.data.reason, 'product_not_found');
    assert.deepEqual(previewB.data.buttons, []);
    assert.doesNotMatch(previewB.data.text, /۱٬۲۵۰٬۰۰۰/);

    assert.equal((await request(`/variants/${variantId}/sell`, 'POST', { quantity: 1 }, tokenB)).status, 404);
    assert.equal((await request(`/variants/${variantId}`, 'PATCH', { stock: 500 }, tokenA)).status, 400);
    const results = await Promise.all(Array.from({ length: 20 }, () => request(`/variants/${variantId}/sell`, 'POST', { quantity: 1 }, tokenA)));
    assert.equal(results.filter(r => r.status === 201).length, 5, JSON.stringify(results));
    assert.equal(results.filter(r => r.status === 409).length, 15, JSON.stringify(results));
    const loaded = await request(`/products/${id}`, 'GET', undefined, tokenA);
    assert.equal(loaded.data.variants[0].stock, 0);
    const ledger = await request(`/variants/${variantId}/movements`, 'GET', undefined, tokenA);
    assert.equal(ledger.status, 200);
    assert.equal(ledger.data.length, 6);
    assert.equal(ledger.data.reduce((sum: number, row: { delta: number }) => sum + row.delta, 0), 0);
    assert.equal((await request(`/variants/${variantId}/movements`, 'GET', undefined, tokenB)).status, 404);
    assert.equal((await request(`/variants/${variantId}/stock`, 'POST', { delta: 3, reason: 'restock' }, tokenA)).data.stock, 3);
    const idempotencyKey = `sale_${run}`;
    const keyed = await Promise.all(Array.from({ length: 10 }, () => request(`/variants/${variantId}/sell`, 'POST', { quantity: 1 }, tokenA, { 'Idempotency-Key': idempotencyKey })));
    assert.ok(keyed.every(item => item.status === 201), JSON.stringify(keyed));
    assert.ok(keyed.every(item => item.data.stock === 2));
    assert.equal((await request(`/variants/${variantId}`, 'GET', undefined, tokenA)).data.stock, 2);
    assert.equal((await request(`/variants/${variantId}/sell`, 'POST', { quantity: 2 }, tokenA, { 'Idempotency-Key': idempotencyKey })).status, 409);
    assert.equal((await request(`/variants/${variantId}/sell`, 'POST', { quantity: 1 }, tokenB, { 'Idempotency-Key': `other_${run}` })).status, 404);
    assert.equal((await request(`/variants/${variantId}`, 'DELETE', undefined, tokenB)).status, 404);
    assert.equal((await request(`/variants/${variantId}`, 'DELETE', undefined, tokenA)).status, 200);
    assert.equal((await request(`/variants/${variantId}/sell`, 'POST', { quantity: 1 }, tokenA)).status, 409);
    const archivedPreview = await request('/bot/preview', 'POST', { message: 'قیمت مانتو آبی چنده؟' }, tokenA);
    assert.notEqual(archivedPreview.data.kind, 'answer');
    assert.equal((await request(`/products/${id}`, 'DELETE', undefined, tokenB)).status, 404);
    assert.equal((await request(`/products/${id}`, 'DELETE', undefined, tokenA)).status, 200);

    const upload = async (token: string | undefined, name: string, bytes: Buffer) => {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(bytes)]), name);
      const response = await fetch(base + '/catalog/import', { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form });
      return { status: response.status, data: await response.json() as any };
    };
    const csv = Buffer.from('نام محصول,قیمت,موجودی,سایز,رنگ,sku\nمانتو,۱۲۵۰۰۰۰,۳,۴۰,آبی,S1\nکیف,not-a-price,۲,,,S2\nشلوار,۳۰۰,۱,,,S1\n');
    assert.equal((await upload(undefined, 'catalog.csv', csv)).status, 401);
    const imported = await upload(tokenA, 'catalog.csv', csv);
    assert.equal(imported.status, 201, JSON.stringify(imported));
    assert.equal(imported.data.imported, 1);
    assert.equal(imported.data.failed, 2);
    assert.deepEqual(imported.data.results.map((r: any) => r.row), [2, 3, 4]);
    const importedId = imported.data.results[0].productId;
    const importedVariantId = imported.data.results[0].variantId;
    const importedProduct = await request(`/products/${importedId}`, 'GET', undefined, tokenA);
    assert.equal(importedProduct.data.variants[0].price, 1250000);
    assert.equal(importedProduct.data.variants[0].stock, 3);
    const importedLedger = await request(`/variants/${importedVariantId}/movements`, 'GET', undefined, tokenA);
    assert.equal(importedLedger.data[0].delta, 3);
    assert.equal(importedLedger.data[0].reason, 'import');
    assert.equal((await request(`/products/${importedId}`, 'GET', undefined, tokenB)).status, 404);
    const otherShop = await upload(tokenB, 'catalog.csv', Buffer.from('title,price,stock,sku\nدیگر,42,0,S1\n'));
    assert.equal(otherShop.data.imported, 1);
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Products');
    sheet.addRow(['title', 'price', 'stock', 'color']);
    sheet.addRow(['کفش', 250000, 2, 'مشکی']);
    sheet.addRow(['فرمول', { formula: '1+1', result: 2 }, 1, '']);
    const excel = await upload(tokenA, 'catalog.xlsx', Buffer.from(await workbook.xlsx.writeBuffer()));
    assert.equal(excel.status, 201, JSON.stringify(excel));
    assert.equal(excel.data.imported, 1);
    assert.equal(excel.data.failed, 1);
    assert.equal((await upload(tokenA, 'fake.xlsx', Buffer.from('not an archive'))).status, 400);
    assert.equal((await upload(tokenA, 'bad.csv', Buffer.from('title,stock\nX,2\n'))).status, 400);
    assert.equal((await upload(tokenA, 'oversize.csv', Buffer.alloc(2 * 1024 * 1024 + 1))).status, 413);

    // Repeated cancellation during preparation must restore stock just once.
    const shopId = owner.shop!.id;
    const variantBefore = await db.variant.findUniqueOrThrow({ where: { id: variantId } });
    const packing = await db.order.create({ data: {
      shopId, code: randomUUID(), total: 2000, paidAt: new Date(), status: 'PREPARING',
      items: { create: [{ shopId, variantId, title: 'نمونه', spec: '', price: 1000, quantity: 2 }] },
    } });
    const cancel = () => request(`/orders/${packing.id}/status`, 'POST', { status: 'CANCELLED' }, tokenA);
    const cancellations = await Promise.all([cancel(), cancel()]);
    assert.ok(cancellations.some(r => r.data.status === 'CANCELLED'));
    const variantAfter = await db.variant.findUniqueOrThrow({ where: { id: variantId } });
    assert.equal(variantAfter.stock, variantBefore.stock + 2);

  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      await new Promise<void>(resolve => child.once('exit', () => resolve()));
    }
    const users = await db.user.findMany({ where: { email: { in: emails } }, include: { shop: true } });
    const shopIds = users.flatMap(u => u.shop ? [u.shop.id] : []);
    await db.order.deleteMany({ where: { shopId: { in: shopIds } } });
    await db.stockOperation.deleteMany({ where: { shopId: { in: shopIds } } });
    await db.stockMovement.deleteMany({ where: { shopId: { in: shopIds } } });
    await db.variant.deleteMany({ where: { shopId: { in: shopIds } } });
    await db.product.deleteMany({ where: { shopId: { in: shopIds } } });
    await db.shop.deleteMany({ where: { id: { in: shopIds } } });
    await db.user.deleteMany({ where: { email: { in: emails } } });
    await db.$disconnect();
  }
});

test('real PostgreSQL: discount usage row lock caps concurrent checkout; tickets isolate owners', {skip:!databaseUrl,timeout:60000},async()=>{
  const { lockDiscount }=await import('../src/discounts/discounts');
  const { SupportService }=await import('../src/support/support.service');
  const db=new PrismaClient({datasources:{db:{url:databaseUrl}}});
  const run=randomUUID();
  const a=await db.user.create({data:{email:`discount-${run}@example.com`,passwordHash:'test-only'}});
  const b=await db.user.create({data:{email:`support-${run}@example.com`,passwordHash:'test-only'}});
  const shop=await db.shop.create({data:{ownerId:a.id,name:'Test only'}});
  try {
    const coupon=await db.productDiscount.create({data:{shopId:shop.id,code:'SAVE10',mode:'PERCENT',percent:10,productIds:[],startsAt:new Date(Date.now()-10000),expiresAt:new Date(Date.now()+60000),totalLimit:1}});
    const runCheckout=(customerKey:string)=>db.$transaction(async tx=>{
      const locked=await lockDiscount(tx,shop.id,'SAVE10',customerKey);
      return tx.order.create({data:{shopId:shop.id,code:randomUUID(),subtotal:100,discount:10,total:90,appliedDiscountCode:locked.code,discountUse:{create:{discountId:locked.id,customerKey}}}});
    });
    const results=await Promise.allSettled([runCheckout('a'),runCheckout('b')]);
    assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(await db.productDiscountUse.count({where:{discountId:coupon.id}}),1);
    const service=new SupportService(db as any);
    const ticket=await service.create({role:'seller',ownerId:a.id},{subject:'test',category:'other',message:'test'},undefined);
    await assert.rejects(service.detail({role:'seller',ownerId:b.id},ticket.id));
    await service.reply({role:'admin'},ticket.id,{message:'answer'},undefined);
    const detail=await service.detail({role:'seller',ownerId:a.id},ticket.id);
    assert.equal(detail.messages.length,2);
    const key='A'.repeat(43);
    const {createHash}=await import('node:crypto');
    const guest=await db.supportTicket.create({data:{subject:'legacy test',category:'other',guestTokenHash:createHash('sha256').update(key).digest('hex')}});
    try {
      await assert.rejects(service.claim(a.id,{id:guest.id,key:'B'.repeat(43)}));
      await assert.rejects(service.detail({role:'seller',ownerId:a.id},guest.id));
      await service.claim(a.id,{id:guest.id,key});
      await assert.rejects(service.claim(b.id,{id:guest.id,key}));
      assert.equal((await service.detail({role:'seller',ownerId:a.id},guest.id)).id,guest.id);
    } finally {await db.supportTicket.delete({where:{id:guest.id}})}
  } finally {
    await db.order.deleteMany({where:{shopId:shop.id}});
    await db.shop.delete({where:{id:shop.id}});
    await db.user.deleteMany({where:{id:{in:[a.id,b.id]}}});
    await db.$disconnect();
  }
});
