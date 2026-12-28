/**
 * تست اینستاگرام (BoxAPI) بدون شبکه‌ی واقعی و بدون توکن واقعی.
 *
 * مثل تست تلگرام: یک سرور HTTP جعلی نقش `api.sendbox.chat` را بازی می‌کند و
 * هر درخواست `/service/actions/<اکشن>` را ثبت می‌کند. امضا هم با همان تابعی
 * ساخته می‌شود که سرور استفاده می‌کند تا «همان چیزی که می‌فرستیم» تست شود، نه
 * یک رشته‌ی دستی.
 *
 * بخش‌های دیتابیسی وقتی `DATABASE_URL` نباشد skip می‌شوند.
 */
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { verifySignature, signPayload } from '../src/instagram/signature';
import { toPlainText, toInstagramActions, splitInstagramMessage } from '../src/instagram/format';
import { InstagramClient } from '../src/instagram/instagram.client';
import { detectIntents } from '../src/telegram/understanding';

type Captured = { action: string; body: Record<string, unknown>; apiKey: string };

const API_KEY = 'test-api-key-123';
const ACCOUNT_ID = '11111111-2222-3333-4444-555555555555';
/** پیج دوم روی همان حساب باکس‌ای‌پی؛ برای تست «این پیج مال دیگری است». */
const OTHER_ACCOUNT_ID = '99999999-8888-7777-6666-555555555555';
const WEBHOOK_SECRET = 'test-webhook-secret';

let server: Server;
let databaseReady = false;
let prisma: import('@prisma/client').PrismaClient;
let service: import('../src/instagram/instagram.service').InstagramService;
let seed: { shopId: string; variantId: string; productId: string; channelCode: string };
let captured: Captured[] = [];

function reset() { captured = []; }

before(async () => {
  // ---- سرور جعلی BoxAPI ---------------------------------------------------
  server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => { raw += chunk; });
    request.on('end', () => {
      // فهرست پیج‌های لاگین‌شده (GET، بدون بدنه) — ستون فقرات اتصال چندفروشگاهی.
      if (request.method === 'GET' && request.url === '/api/v1/service/accounts') {
        if (String(request.headers['x-api-key'] ?? '') !== API_KEY) {
          response.statusCode = 401;
          response.setHeader('content-type', 'application/json');
          response.end(JSON.stringify({ success: false, message: 'unauthorized' }));
          return;
        }
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({
          success: true,
          data: [
            { id: ACCOUNT_ID, username: 'shop_test_page', instagram_user_id: '17841400', profile_photo: 'https://cdn.test/p.jpg', is_active: true, expires_at: '2030-01-01T00:00:00.000Z' },
            { id: OTHER_ACCOUNT_ID, username: 'someone_else_page', instagram_user_id: '17841401', profile_photo: '', is_active: true, expires_at: '2030-01-01T00:00:00.000Z' },
          ],
          pagination: { current_page: 1, last_page: 1, per_page: 20, total: 2 },
        }));
        return;
      }
      const match = /^\/api\/v1\/service\/actions\/(\w+)$/.exec(request.url ?? '');
      if (!match) {
        response.statusCode = 404;
        response.end('{}');
        return;
      }
      const body = raw ? JSON.parse(raw) as Record<string, unknown> : {};
      captured.push({ action: match[1], body, apiKey: String(request.headers['x-api-key'] ?? '') });

      const respond = (payload: unknown, status = 200) => {
        response.statusCode = status;
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify(payload));
      };
      if (String(body.message ?? '').includes('FAIL_SEND')) {
        return respond({ ok: false, message: 'recipient not reachable' }, 200);
      }
      return respond({ ok: true, message_id: `mid_${captured.length}` });
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/api/v1`;

  process.env.INSTAGRAM_BASE_URL = base;
  process.env.INSTAGRAM_API_KEY = API_KEY;
  process.env.INSTAGRAM_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.INSTAGRAM_LOGIN_URL = 'https://api.sendbox.chat/instagram-oauth?token=demo';
  process.env.PUBLIC_API_URL = 'https://api.example.test';

  // ---- دیتابیس ------------------------------------------------------------
  const { PrismaClient } = await import('@prisma/client');
  const { databaseUrl } = await import('../src/config');
  const url = databaseUrl(process.env);
  if (!url) return;
  prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    await prisma.$queryRaw`SELECT 1`;
    databaseReady = true;
  } catch { databaseReady = false; return; }

  const { InstagramService } = await import('../src/instagram/instagram.service');
  const { OrdersService } = await import('../src/orders/orders.service');
  const { ShopPaymentMethodsService } = await import('../src/payments/shop-payment-methods.service');
  const { CartService } = await import('../src/orders/cart.service');
  const paymentMethods = {activeForCustomer:async()=>[{id:'test',holderName:'نمونه',cardNumber:'1234567890123456'}]} as unknown as InstanceType<typeof ShopPaymentMethodsService>;
  const cart = new CartService(prisma as never);
  const { TelegramService } = await import('../src/telegram/telegram.service');
  const { AiService } = await import('../src/ai/ai.service');
  const { AuditService } = await import('../src/logging/audit.service');
  const audit = new AuditService(prisma as never, false);
  // جایگزین سرویس رخداد زنده: در تست رفتار واقعی SSE لازم نیست، فقط نباید بترکد.
  const realtimeStub = { emitShop: () => undefined, emitAdmin: () => undefined } as never;
const subscriptionStub = { botAccess: async () => ({ active: true }), assertCanConnect: async () => undefined } as never;
  const telegram = new TelegramService(prisma as never, audit, undefined as never, paymentMethods, new AiService(), realtimeStub, subscriptionStub, cart, {} as never);
  const orders = new OrdersService(prisma as never, audit, telegram, realtimeStub, {} as never, {} as never);
  Object.assign(telegram, { orders });

  // اتصال حساب از اجرای قبلی آزاد می‌شود؛ وگرنه پیام‌ها به فروشگاه قدیمی
  // (که هنوز در دیتابیس تست است) می‌رود و تست بی‌دلیل قرمز می‌شود.
  await prisma.channel.updateMany({
    where: { instagramAccountId: { in: [ACCOUNT_ID, OTHER_ACCOUNT_ID] } },
    data: {
      instagramAccountId: null, instagramLinkedAt: null, instagramUsername: null,
      instagramProfilePhoto: null, instagramExpiresAt: null,
    },
  });

  // داده‌ی تست
  const user = await prisma.user.create({
    data: {
      email: `ig-${Date.now()}@example.com`,
      passwordHash: 'x',
      shop: { create: { name: 'فروشگاه تست اینستاگرام', shipping: 'ارسال با پست، ۲ تا ۴ روز کاری.', workingHours: 'هر روز ۹ تا ۱۸.' } },
    },
    include: { shop: true },
  });
  const shopId = user.shop!.id;
  const product = await prisma.product.create({
    data: {
      shopId, title: 'مانتو کتان تابستانه', active: true,
      variants: { create: [{ size: 'M', color: 'کرم', price: 890000, stock: 7 }] },
    },
    include: { variants: true },
  });
  const channelCode = `ig${Date.now().toString(36).slice(-6)}`;
  // پیج از این پس مالکِ فروشگاه است (نه env): همان چیزی که پنل ثبت می‌کند.
  await prisma.channel.create({
    data: {
      shopId,
      code: channelCode,
      instagramAccountId: ACCOUNT_ID,
      instagramUsername: 'shop_test_page',
      instagramLinkedAt: new Date(),
    },
  });
  // در حالت تک‌فروشگاهی، پیام حساب ناشناس به فروشگاه پیش‌فرض وصل می‌شود.

  seed = { shopId, variantId: product.variants[0].id, productId: product.id, channelCode };
  service = new InstagramService(prisma as never, audit, realtimeStub, new AiService(), orders, paymentMethods, {processComment:async()=>undefined} as never, telegram, subscriptionStub, cart);
});

after(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  if (prisma) await prisma.$disconnect();
});

/** رویداد تازه با شناسه‌ی یکتا؛ جدول InstagramEvent بین اجراها پاک نمی‌شود. */
function event(body: { text?: string; payload?: string; senderId?: string; echo?: boolean; eventId?: string }) {
  const senderId = body.senderId ?? `1784${Math.floor(Math.random() * 1_000_000_000)}`;
  const messaging: Record<string, unknown> = {
    sender: { id: senderId, name: 'سارا' },
    recipient: { id: ACCOUNT_ID },
    timestamp: Date.now(),
  };
  if (body.payload) messaging.postback = { title: 'انتخاب', payload: body.payload };
  else messaging.message = { mid: `mid_${Math.random()}`, text: body.text ?? '', is_echo: body.echo ?? false };

  return {
    event_id: body.eventId ?? `evt_${Math.random().toString(36).slice(2)}`,
    event_type: body.payload ? 'messaging_postbacks' : 'messaging',
    account_id: ACCOUNT_ID,
    data: { messaging: [messaging] },
  };
}

describe('امضای webhook', () => {
  it('امضای درست پذیرفته می‌شود', () => {
    const now = Date.now();
    const timestamp = String(Math.floor(now / 1000));
    const raw = '{"event_id":"e1","event_type":"messaging"}';
    const signature = signPayload(WEBHOOK_SECRET, timestamp, raw);
    const result = verifySignature({ rawBody: raw, signature, timestamp, secret: WEBHOOK_SECRET, nowMs: now });
    assert.deepEqual(result, { ok: true, enforced: true });
  });

  it('بدنه‌ی دستکاری‌شده رد می‌شود', () => {
    const now = Date.now();
    const timestamp = String(Math.floor(now / 1000));
    const signature = signPayload(WEBHOOK_SECRET, timestamp, '{"a":1}');
    const result = verifySignature({ rawBody: '{"a":2}', signature, timestamp, secret: WEBHOOK_SECRET, nowMs: now });
    assert.equal(result.ok, false);
  });

  it('مهر زمانی قدیمی رد می‌شود (پنجره‌ی ۳۰۰ ثانیه)', () => {
    const old = Date.now() - 400_000;
    const timestamp = String(Math.floor(old / 1000));
    const raw = '{}';
    const signature = signPayload(WEBHOOK_SECRET, timestamp, raw);
    const result = verifySignature({ rawBody: raw, signature, timestamp, secret: WEBHOOK_SECRET });
    assert.equal(result.ok, false);
    assert.equal(result.ok === false && result.reason, 'stale_timestamp');
  });

  it('بدون سکرت، امضا تحمیل نمی‌شود', () => {
    const result = verifySignature({ rawBody: '{}', secret: '' });
    assert.deepEqual(result, { ok: true, enforced: false });
  });

  it('مهر زمانی غیرعددی رد می‌شود', () => {
    const result = verifySignature({ rawBody: '{}', signature: 'sha256=aa', timestamp: 'abc', secret: WEBHOOK_SECRET });
    assert.equal(result.ok === false && result.reason, 'bad_timestamp');
  });
});

describe('تبدیل قالب برای دایرکت', () => {
  it('تگ‌های HTML و موجودیت‌ها پاک می‌شوند', () => {
    assert.equal(toPlainText('<b>سلام</b> &amp; خداحافظ'), 'سلام & خداحافظ');
    assert.equal(toPlainText('خط یک<br>خط دو'), 'خط یک\nخط دو');
  });

  it('همه‌ی دکمه‌ها به پاسخ سریع تبدیل می‌شوند (buttons در اینستاگرام پشتیبانی نمی‌شود)', () => {
    const two = toInstagramActions([[{ text: 'اول', data: 'p:1' }], [{ text: 'دوم', url: 'https://x.test' }]]);
    assert.equal(two.buttons, undefined);
    assert.equal(two.quickReplies?.length, 2);
    assert.equal(two.quickReplies?.[0].payload, 'p:1');
    // دکمه‌ی لینک‌دار: payload برای سرویس + لینک در متن پیام.
    assert.equal(two.quickReplies?.[1].payload, 'url:https://x.test');
    assert.deepEqual(two.links, ['https://x.test']);
  });

  it('پاسخ سریع از سقف ۱۳ عدد رد نمی‌شود', () => {
    const many = toInstagramActions(Array.from({ length: 20 }, (_, index) => [{ text: `گزینه ${index}`, data: `p:${index}` }]));
    assert.equal(many.quickReplies?.length, 13);
  });

  it('عنوان دکمه از ۲۰ کاراکتر رد نمی‌شود', () => {
    const actions = toInstagramActions([[{ text: '۱ مانتو کتان تابستانه بلند و کشیده', data: 'p:1' }]]);
    assert.ok((actions.quickReplies?.[0].title.length ?? 0) <= 20);
  });

  it('متن بلند روی مرز خط شکسته می‌شود', () => {
    const line = 'الف'.repeat(600);
    const parts = splitInstagramMessage(`${line}\n${line}\n${line}`);
    assert.ok(parts.length >= 2);
    for (const part of parts) assert.ok(part.length <= 1000);
  });
});

describe('کلاینت BoxAPI', () => {
  it('درخواست با هدر X-Api-Key و account_id می‌رود', async () => {
    reset();
    const client = new InstagramClient({
      baseUrl: process.env.INSTAGRAM_BASE_URL!, apiKey: API_KEY, webhookSecret: WEBHOOK_SECRET,
      loginUrl: '', timeoutMs: 5000,
    });
    const result = await client.sendMessage(ACCOUNT_ID, { recipientId: '17840001', message: 'سلام' });
    assert.equal(result.ok, true);
    assert.equal(captured.length, 1);
    assert.equal(captured[0].action, 'send_message');
    assert.equal(captured[0].apiKey, API_KEY);
    assert.equal(captured[0].body.account_id, ACCOUNT_ID);
    assert.equal(captured[0].body.recipient_id, '17840001');
  });

  it('خطای منطقی BoxAPI موفق حساب نمی‌شود', async () => {
    const client = new InstagramClient({
      baseUrl: process.env.INSTAGRAM_BASE_URL!, apiKey: API_KEY, webhookSecret: WEBHOOK_SECRET,
      loginUrl: '', timeoutMs: 5000,
    });
    const result = await client.sendMessage(ACCOUNT_ID, { recipientId: '17840001', message: 'FAIL_SEND' });
    assert.equal(result.ok, false);
  });

  it('بدون توکن هیچ درخواستی نمی‌رود', async () => {
    reset();
    const client = new InstagramClient({
      baseUrl: process.env.INSTAGRAM_BASE_URL!, apiKey: '', webhookSecret: '',
      loginUrl: '', timeoutMs: 5000,
    });
    const result = await client.sendMessage(ACCOUNT_ID, { recipientId: '17840001', message: 'سلام' });
    assert.equal(result.ok, false);
    assert.equal(captured.length, 0);
  });
});

describe('جریان پیام اینستاگرام', () => {
  it('پیام مشتری → پاسخ بات در دایرکت + ثبت در تاریخچه', async t => {
    if (!databaseReady) return t.skip('DATABASE_URL لازم است');
    reset();
    const senderId = `1784${Date.now() % 1_000_000}`;
    const result = await service.handleWebhook(event({ text: 'قیمت مانتو کتان تابستانه چند است؟', senderId }));
    assert.equal(result.status, 'handled');
    assert.ok(captured.some(item => item.action === 'send_message' && item.body.recipient_id === senderId));

    const chatId = `ig:${senderId}`;
    const messages = await prisma.chatMessage.findMany({ where: { shopId: seed.shopId, chatId }, orderBy: { createdAt: 'asc' } });
    assert.equal(messages[0].direction, 'in');
    assert.equal(messages[0].text, 'قیمت مانتو کتان تابستانه چند است؟');
    assert.ok(messages.some(item => item.direction === 'out'));
  });

  it('همان event_id دوباره پردازش نمی‌شود', async t => {
    if (!databaseReady) return t.skip('DATABASE_URL لازم است');
    const payload = event({ text: 'سلام' });
    const first = await service.handleWebhook(payload);
    reset();
    const second = await service.handleWebhook(payload);
    assert.equal(first.status, 'handled');
    assert.equal(second.status, 'duplicate');
    assert.equal(captured.length, 0);
  });

  it('اکوی پیام خود پیج نادیده گرفته می‌شود', async t => {
    if (!databaseReady) return t.skip('DATABASE_URL لازم است');
    reset();
    const result = await service.handleWebhook(event({ text: 'پیام خودمان', echo: true }));
    assert.equal(result.status, 'ignored');
    assert.equal(captured.length, 0);
  });

  it('دکمه‌ی «ثبت سفارش» مرحله‌ی اول سفارش را می‌فرستد', async t => {
    if (!databaseReady) return t.skip('DATABASE_URL لازم است');
    reset();
    const result = await service.handleWebhook(event({ payload: `ord:${seed.variantId}` }));
    assert.equal(result.status, 'handled');
    const sent = captured.find(item => item.action === 'send_message');
    assert.ok(sent, 'پیام مرحله‌ی سفارش ارسال نشد');
    assert.match(String(sent!.body.message), /سفارش/u);
  });

  it('وضعیت اتصال، توکن را برنمی‌گرداند', async t => {
    if (!databaseReady) return t.skip('DATABASE_URL لازم است');
    const status = await service.status(seed.shopId);
    const serialized = JSON.stringify(status);
    assert.equal(status.configured, true);
    assert.ok(!serialized.includes(API_KEY), 'توکن در پاسخ وضعیت لو رفت');
    assert.ok(!serialized.includes(WEBHOOK_SECRET), 'سکرت در پاسخ وضعیت لو رفت');
    assert.equal(status.webhookUrl, 'https://api.example.test/webhooks/instagram');
    assert.equal(status.signatureEnforced, true);
    assert.equal(status.accountLinked, true, 'پیج به فروشگاه وصل نشده است');
    assert.equal(status.account?.username, 'shop_test_page');
  });

  it('فهرست پیج‌ها فقط پیج آزاد و پیج خود فروشگاه را نشان می‌دهد', async t => {
    if (!databaseReady) return t.skip('DATABASE_URL لازم است');
    // یک فروشگاه دوم که پیج دیگر را گرفته است
    const rival = await prisma.user.create({
      data: { email: `ig-rival-${Date.now()}@example.com`, passwordHash: 'x', shop: { create: { name: 'فروشگاه رقیب' } } },
      include: { shop: true },
    });
    await prisma.channel.upsert({
      where: { shopId: rival.shop!.id },
      create: { shopId: rival.shop!.id, code: `rv${Date.now().toString(36).slice(-5)}`, instagramAccountId: OTHER_ACCOUNT_ID },
      update: { instagramAccountId: OTHER_ACCOUNT_ID },
    });

    const result = await service.accounts(seed.shopId);
    assert.equal(result.ok, true);
    const ids = result.items.map(item => item.id);
    assert.ok(ids.includes(ACCOUNT_ID), 'پیج آزاد خودِ فروشگاه باید در فهرست باشد');
    assert.ok(!ids.includes(OTHER_ACCOUNT_ID), 'پیج فروشگاه دیگر نباید دیده شود');
    assert.equal(result.items.find(item => item.id === ACCOUNT_ID)?.mine, true);
  });

  it('وصل‌کردن پیجِ فروشگاه دیگر رد می‌شود', async t => {
    if (!databaseReady) return t.skip('DATABASE_URL لازم است');
    const result = await service.link(seed.shopId, OTHER_ACCOUNT_ID);
    assert.equal(result.ok, false);
    assert.match(String('error' in result ? result.error : ''), /فروشگاه دیگری|فهرست/u);
  });

  it('وصل‌کردن پیج معتبر، شناسه و نام کاربری را ذخیره می‌کند', async t => {
    if (!databaseReady) return t.skip('DATABASE_URL لازم است');
    const result = await service.link(seed.shopId, ACCOUNT_ID);
    assert.equal(result.ok, true);
    const channel = await prisma.channel.findFirst({ where: { shopId: seed.shopId } });
    assert.equal(channel?.instagramAccountId, ACCOUNT_ID);
    assert.equal(channel?.instagramUsername, 'shop_test_page');
  });

  it('پیام حسابی که به هیچ فروشگاهی وصل نیست پردازش نمی‌شود', async t => {
    if (!databaseReady) return t.skip('DATABASE_URL لازم است');
    reset();
    const payload = event({ text: 'سلام' });
    payload.account_id = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const result = await service.handleWebhook(payload);
    assert.equal(result.status, 'ignored');
    assert.equal(captured.length, 0, 'برای حساب ناشناس هیچ پیامی نباید برود');
  });

  it('قطع اتصال پیج، ارسال را متوقف می‌کند', async t => {
    if (!databaseReady) return t.skip('DATABASE_URL لازم است');
    const removed = await service.unlink(seed.shopId);
    assert.equal(removed.ok, true);
    const status = await service.status(seed.shopId);
    assert.equal(status.accountLinked, false);
    // برگرداندن پیج تا بقیه‌ی تست‌ها به آن نیاز دارند
    await service.link(seed.shopId, ACCOUNT_ID);
  });

  it('پاسخ فروشنده از پنل به دایرکت می‌رود', async t => {
    if (!databaseReady) return t.skip('DATABASE_URL لازم است');
    reset();
    const chatId = `ig:1784999${Date.now() % 1000}`;
    await prisma.telegramConversation.create({ data: { shopId: seed.shopId, chatId, firstName: 'سارا' } });
    const sent = await service.sendFromPanel(seed.shopId, chatId, 'سلام، موجود است.');
    assert.equal(sent.ok, true);
    const capturedSend = captured.find(item => item.action === 'send_message');
    assert.ok(capturedSend);
    assert.equal(capturedSend!.body.recipient_id, chatId.slice(3));
  });
});

describe('شکل‌های مختلف بدنه‌ی webhook', () => {
  const { collectMessages } = require('../src/instagram/instagram.service') as typeof import('../src/instagram/instagram.service');

  it('بدنه‌ی استاندارد مستندات را می‌خواند', () => {
    const items = collectMessages({ data: { messaging: [{ sender: { id: '1' }, message: { text: 'سلام' } }] } });
    assert.equal(items.length, 1);
    assert.equal(items[0].sender?.id, '1');
    assert.equal(items[0].message?.text, 'سلام');
  });

  it('پیام تودرتو در data.entry[] را هم پیدا می‌کند', () => {
    const payload = {
      data: { entry: [{ id: 'x', messaging: [{ sender: { id: '2' }, message: { text: 'قیمت؟' } }] }] },
    };
    const items = collectMessages(payload);
    assert.equal(items.length, 1);
    assert.equal(items[0].sender?.id, '2');
  });

  it('پیام سطح‌بالا با کلیدهای from/to را هم می‌خواند', () => {
    const items = collectMessages({ from: { id: '3' }, to: { id: '9' }, text: 'سلام' });
    assert.equal(items.length, 1);
    assert.equal(items[0].sender?.id, '3');
    assert.equal(items[0].recipient?.id, '9');
    assert.equal(items[0].message?.text, 'سلام');
  });

  it('رویداد بدون متن (دیده‌شدن/تایپ) پیام حساب نمی‌شود', () => {
    assert.equal(collectMessages({ sender: { id: '4' }, message: { is_echo: false } }).length, 0);
    assert.equal(collectMessages({ read: { mid: 'x' }, sender: { id: '5' } }).length, 0);
  });

  it('رویداد action.send_message با بدنه‌ی تودرتو در جریان واقعی پردازش می‌شود', async t => {
    if (!databaseReady) return t.skip('DATABASE_URL لازم است');
    reset();
    const senderId = `1785${Date.now() % 1_000_000}`;
    const result = await service.handleWebhook({
      event_id: `evt_shape_${Date.now()}`,
      event_type: 'action.send_message',
      account_id: ACCOUNT_ID,
      data: { message: { sender: { id: senderId, name: 'نگار' }, recipient: { id: ACCOUNT_ID }, text: 'سلام، موجوده؟' } },
    } as never);
    assert.equal(result.status, 'handled');
    assert.ok(captured.some(item => item.action === 'send_message' && item.body.recipient_id === senderId));
  });
});

describe('انتخاب محصول بدون دکمه (نسخه‌ی وب اینستاگرام)', () => {
  it('پس از فهرست، تایپ «۱» محصول اول همان فهرست را باز می‌کند', async t => {
    if (!databaseReady) return t.skip('DATABASE_URL لازم است');
    const senderId = `1786${Date.now() % 1_000_000}`;
    reset();
    // دستور /products فهرست کامل را می‌فرستد و همان فهرست ذخیره می‌شود.
    const list = await service.handleWebhook(event({ text: '/products', senderId }));
    assert.equal(list.status, 'handled');
    const listMessage = String(captured.filter(item => item.action === 'send_message').at(-1)?.body.message ?? '');
    assert.ok(listMessage.includes('شماره'), 'راهنمای انتخاب با شماره در متن نیست');
    const firstPick = (captured.filter(item => item.action === 'send_message').at(-1)?.body.quick_replies as { payload?: string }[] | undefined)
      ?.map(item => item.payload ?? '').find(payload => payload.startsWith('p:'));
    assert.ok(firstPick, 'پاسخ سریع محصول در پیام فهرست نیست');

    reset();
    const pick = await service.handleWebhook(event({ text: '۱', senderId }));
    assert.equal(pick.status, 'handled');
    assert.equal((pick as { kind?: string }).kind, 'product_pick');
    const sent = captured.find(item => item.action === 'send_message');
    assert.ok(sent, 'پیام انتخاب محصول ارسال نشد');
    // دکمه‌ی ثبت سفارش باید همراه پیام باشد (پاسخ سریع، نه buttons).
    assert.equal(sent.body.buttons, undefined);
    assert.ok(Array.isArray(sent.body.quick_replies));
  });

  it('کد محصول هم انتخاب را انجام می‌دهد', async t => {
    if (!databaseReady) return t.skip('DATABASE_URL لازم است');
    const code = seed.productId.replace(/-/g, '').slice(0, 6).toUpperCase();
    reset();
    const result = await service.handleWebhook(event({ text: code }));
    assert.equal(result.status, 'handled');
    assert.equal((result as { kind?: string }).kind, 'product_pick');
    assert.equal(captured.filter(item=>item.action==='send_message').length, 1);
  });

  it('«۱» بدون فهرست قبلی محصول باز نمی‌کند', async t => {
    if (!databaseReady) return t.skip('DATABASE_URL لازم است');
    reset();
    const result = await service.handleWebhook(event({ text: '۱' }));
    assert.notEqual((result as { kind?: string }).kind, 'product_pick');
  });

  it('شماره‌ی بی‌ربط (صفر) محصول انتخاب نمی‌کند', async t => {
    if (!databaseReady) return t.skip('DATABASE_URL لازم است');
    reset();
    const result = await service.handleWebhook(event({ text: '۰' }));
    assert.notEqual((result as { kind?: string }).kind, 'product_pick');
  });
});

describe('سؤال قیمت در کامنت روی پست لینک‌شده', () => {
  it('عبارت‌های «قیمت چنده» intent قیمت می‌دهند', () => {
    for (const text of ['قیمت چنده', 'قیمتش چنده', 'قیمت این چنده؟', 'قیمتش چند؟']) {
      const hit = detectIntents(text).find(item => item.id === 'price');
      assert.ok(hit && hit.score >= 1, `عبارت «${text}» intent قیمت ندارد`);
    }
  });

  function commentEvent(text: string, mediaId: string) {
    return {
      event_id: `evt_${Math.random().toString(36).slice(2)}`,
      event_type: 'comments',
      account_id: ACCOUNT_ID,
      data: {
        comments: [{
          comment_id: `c_${Math.random().toString(36).slice(2)}`,
          text,
          sender: { id: `1785${Math.floor(Math.random() * 1_000_000_000)}`, username: 'customer' },
          media: { id: mediaId },
        }],
      },
    };
  }

  it('کامنت «قیمت چنده» روی پست لینک‌شده، قیمت محصول را عمومی جواب می‌دهد', async t => {
    if (!databaseReady) return t.skip('DATABASE_URL لازم است');
    const mediaId = `media_${Date.now()}`;
    await prisma.productPostLink.create({
      data: { shopId: seed.shopId, productId: seed.productId, mediaId, shortcode: 'testpost' },
    });
    reset();
    const result = await service.handleWebhook(commentEvent('قیمت چنده', mediaId));
    assert.equal(result.status, 'handled');
    const reply = captured.find(item => item.action === 'reply_comment');
    assert.ok(reply, 'پاسخ عمومی به کامنت ارسال نشد');
    const message = String(reply.body.message ?? '');
    assert.ok(message.includes('مانتو کتان تابستانه'), 'نام محصول در پاسخ نیست');
    assert.ok(message.includes('۸۹۰٬۰۰۰'), 'قیمت محصول در پاسخ نیست');
  });

  it('کامنت قیمت روی پست بدون لینک، پاسخ عمومی نمی‌دهد', async t => {
    if (!databaseReady) return t.skip('DATABASE_URL لازم است');
    reset();
    await service.handleWebhook(commentEvent('قیمت چنده', `unlinked_${Date.now()}`));
    assert.equal(captured.some(item => item.action === 'reply_comment'), false);
  });
});

it('a DM replying to a seller message bypasses the bot and quotes the seller in the panel', async t => {
  if (!databaseReady) return t.skip('no db');
  const { ChatService } = await import('../src/chat/chat.service');
  const senderId = '178499923456789';
  const chatId = 'ig:' + senderId;
  await prisma.telegramConversation.create({ data: { shopId: seed.shopId, chatId, firstName: 'سارا' } });
  const telegram = (service as any).telegram;
  telegram.moduleRef = { get: () => service };
  const notices: string[] = [];
  t.mock.method(telegram, 'notifyOwner', async (_shop: string, text: string) => { notices.push(text); return true; });
  const chat = new ChatService(prisma as never, { record() {} } as never, telegram, { emitShop() {} } as never);
  reset();
  const sent = await chat.reply(seed.shopId, 'test', chatId, 'فردا مناسب است؟');
  assert.ok(sent.ok);
  const target = await prisma.chatMessage.findUniqueOrThrow({ where: { id: sent.message.id } });
  assert.match(target.providerMessageIds[0], /^mid_/);
  const input = event({senderId, text:'بله ممنون'});
  Object.assign(input.data.messaging[0].message as object, {reply_to: {mid:target.providerMessageIds[0]}});
  await service.handleWebhook(input);
  assert.equal(notices.length,1);
  assert.match(notices[0], /بله ممنون/);
  assert.equal(captured.filter(c=>c.action==='send_message').at(-1)?.body.message, 'پیام شما برای فروشنده ارسال شد.');
  const thread = await chat.thread(seed.shopId,chatId);
  assert.equal(thread.messages.at(-1)?.replyToId, target.id);
  assert.equal(thread.messages.at(-1)?.replyText, target.text);
});
