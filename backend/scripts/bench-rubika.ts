// Run with node --import tsx scripts/bench-rubika.ts (fully synthetic).
// Pass --postgres and TEST_DATABASE_URL to use a rolled-back test fixture.
// In both modes all external I/O (Rubika + admin model) is simulated.
// Fixed dependency latencies isolate serial work in the real webhook and flow.
import { setTimeout as sleep } from 'node:timers/promises';
import { MessengerWebhookController } from '../src/channels/messenger.webhook.controller';
import { TelegramService } from '../src/telegram/telegram.service';
import { PrismaClient, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { SubscriptionsService } from '../src/subscriptions/subscriptions.service';

let sequence = 0;
let dbCalls = 0,
  dbMs = 0;
async function run(menu: boolean, tx?: Prisma.TransactionClient) {
  const calls = { db: 0, api: 0, ai: 0 };
  const query = (value: unknown) => async () => {
    calls.db++;
    await sleep(5);
    return value;
  };
  const convo = {
    id: 'c',
    shopId: 's',
    chatId: 'rubika:u',
    interactiveState: { messageId: '8', nonce: '123456789abc', actions: ['menu:home'] },
  };
  const db: any = tx ?? {
    telegramConversation: {
      findFirst: query(convo),
      upsert: query(convo),
      update: query(convo),
      updateMany: query({ count: 1 }),
    },
    channel: { findFirst: query({ shopId: 's', code: 'shopname' }) },
    shop: {
      findUniqueOrThrow: query({
        id: String(++sequence),
        name: 'باران',
        payment: 'کارت به کارت',
        shipping: 'با پست ارسال می‌کنیم.',
        workingHours: '',
        returns: '',
        handoffMessage: '',
        tone: 'friendly',
      }),
    },
    product: {
      findMany: query([
        { id: 'p', title: 'پتو', variants: [{ id: 'v', size: '', color: '', price: 1000, stock: 5 }] },
      ]),
    },
    chatMessage: { findMany: query([]), create: query({ id: 'm' }) },
    assistantPrompt: { findMany: query([]) },
    knowledgeItem: { findMany: query([]) },
  };
  const user = randomUUID();
  if (tx) {
    const { shop } = await tx.user.create({
      data: {
        email: user + '@example.invalid',
        passwordHash: 'fixture',
        shop: {
          create: {
            name: 'باران',
            shipping: 'با پست ارسال می‌کنیم.',
            trialEndsAt: new Date(Date.now() + 3600000),
            channelConnections: { create: { platform: 'RUBIKA' } },
          },
        },
      },
      include: { shop: true },
    });
    const shopId = shop!.id;
    await tx.channel.create({ data: { shopId, code: user.slice(0, 8) } });
    await tx.telegramConversation.create({
      data: { shopId, chatId: 'rubika:' + user, interactiveState: convo.interactiveState },
    });
    await tx.product.create({ data: { shopId, title: 'پتو', variants: { create: { price: 1000, stock: 5 } } } });
  }
  dbCalls = 0;
  dbMs = 0;
  const ai = {
    enabled: true,
    model: 'fixture',
    complete: async () => {
      calls.ai++;
      await sleep(80);
      return 'سفارش شما با پست ارسال می‌شود.';
    },
  };
  const events: any = { emitShop() {}, emitAdmin() {} };
  const audit: any = { record() {} };
  const subscriptions = tx
    ? new SubscriptionsService(db, audit, {} as never)
    : { botAccess: query({ active: true }), status: query({ active: true }), aiLimitExceeded: query(false) };
  const bot = new TelegramService(
    db,
    audit,
    {} as never,
    {} as never,
    ai as any,
    events,
    subscriptions as any,
    {} as never,
    {} as never,
  );
  const webhook = new MessengerWebhookController(db, events, bot);
  globalThis.fetch = async () => {
    calls.api++;
    await sleep(25);
    return Response.json({ status: 'OK', data: { message_id: '8' } });
  };
  const start = performance.now();
  await webhook.rubika('fixture', {
    update: {
      chat_id: user,
      ...(menu
        ? { inline_message: { chat_id: user, message_id: '8', aux_data: { button_id: 'i:123456789abc:0' } } }
        : { type: 'NewMessage', new_message: { text: 'چطور ارسال می‌کنید؟' } }),
    },
  });
  if (!calls.api || (!menu && !calls.ai)) throw Error('Expected outbound delivery and AI for questions');
  return {
    ...calls,
    ...(tx ? { db: dbCalls, dbMs: Math.round(dbMs) } : {}),
    ms: Math.round(performance.now() - start),
  };
}
async function benchmark(tx?: Prisma.TransactionClient) {
  process.env.RUBIKA_WEBHOOK_SECRET = 'fixture';
  process.env.RUBIKA_BOT_TOKEN = 'fixture';
  for (const menu of [true, false]) {
    await run(menu, tx);
    const times = [];
    for (let i = 0; i < 9; i++) times.push(await run(menu, tx));
    console.log(menu ? 'menu' : 'shipping', times.sort((a, b) => a.ms - b.ms)[4]);
  }
}
async function main() {
  if (!process.argv.includes('--postgres')) return benchmark();
  if (!process.env.TEST_DATABASE_URL) throw Error('Use an isolated TEST_DATABASE_URL');
  const db = new PrismaClient({ datasources: { db: { url: process.env.TEST_DATABASE_URL } } });
  db.$use(async (params, next) => {
    const start = performance.now();
    try {
      return await next(params);
    } finally {
      dbCalls++;
      dbMs += performance.now() - start;
    }
  });
  const rollback = new Error('rollback benchmark');
  try {
    await db.$transaction(
      async (tx) => {
        await benchmark(tx);
        throw rollback;
      },
      { timeout: 30000 },
    );
  } catch (error) {
    if (error !== rollback) throw error;
  } finally {
    await db.$disconnect();
  }
}
void main();
