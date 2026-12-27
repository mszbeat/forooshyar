import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { OrderStatus, Prisma } from '@prisma/client';
import { TelegramService } from '../src/telegram/telegram.service';
import { AssistantService } from '../src/assistant/assistant.service';
import { MessengerWebhookController } from '../src/channels/messenger.webhook.controller';

it('migrations deploy every Prisma order status, independently of ReceiptVerdict', () => {
  const sql =
    readdirSync('prisma/migrations', { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => readFileSync('prisma/migrations/' + d.name + '/migration.sql', 'utf8'))
      .join('\n')
      .match(/(?:CREATE|ALTER) TYPE "OrderStatus"[^;]*;/g)
      ?.join('') ?? '';
  assert.deepEqual(
    Object.keys(OrderStatus).filter((status) => !sql.includes("'" + status + "'")),
    [],
  );
});

function fixture(chatId = 'rubika:u') {
  const convo: any = {
    id: 'c',
    shopId: 's',
    chatId,
    firstName: '',
    draft: null,
    interactiveState: null,
    receiptOrderId: null,
  };
  const messages: any[] = [];
  const outputs: string[] = [];
  const order = { id: 'o', code: 'FY-TEST', total: 20000, items: [{ title: 'کتاب', price: 20000, quantity: 1 }] };
  const write = async ({ data }: any) => {
    for (const [key, value] of Object.entries(data)) convo[key] = value === Prisma.DbNull ? null : value;
    return { ...convo, count: 1 };
  };
  const db: any = {
    telegramConversation: {
      findFirst: async () => ({ ...convo }),
      updateMany: write,
      update: write,
      upsert: async () => ({ ...convo }),
    },
    channel: { findFirst: async () => ({ shopId: 's', code: 'store123' }) },
    shop: {
      findUniqueOrThrow: async () => ({
        id: 's',
        name: 'باران',
        payment: 'کارت به کارت',
        shipping: '',
        workingHours: '',
        handoffMessage: '',
      }),
    },
    chatMessage: {
      create: async ({ data }: any) => {
        messages.push(data);
        return { id: 'm' };
      },
      findMany: async () => [],
    },
    product: { findMany: async () => [] },
    order: {
      findFirst: async ({ where }: any) =>
        where.chatId === chatId && where.shopId === 's' && (!where.id || where.id === 'o') ? order : null,
      findMany: async () => [order],
    },
  };
  const realtime: any = { emitShop() {}, emitAdmin() {} };
  const receipts = { submitReceipt: async (..._args: any[]) => ({ verdict: 'NEEDS_REVIEW', reason: 'بررسی' }) };
  const bot = new TelegramService(
    db,
    { record() {} } as any,
    { create: async () => order } as any,
    {
      activeForCustomer: async () => [{ id: 'm', holderName: 'تست', version: 1, cardNumber: '1234567890123456' }],
    } as any,
    { enabled: false } as any,
    realtime,
    { botAccess: async () => ({ active: true }) } as any,
    { get: async () => [], validate: async () => {}, clear: async () => {} } as any,
    { get: () => receipts } as any,
  );
  const mock = bot as any;
  mock.sendPart = async (_id: string, text: string) => {
    outputs.push(text);
    return true;
  };
  return {
    bot,
    mock,
    convo,
    db,
    messages,
    outputs,
    receipts,
    webhook: new MessengerWebhookController(db, realtime, bot),
  };
}

it('text transfer in photo mode never becomes a shop policy answer or chat history', async () => {
  const { bot, convo, messages, outputs } = fixture();
  convo.receiptOrderId = 'o';
  const reply = await bot.handleMessengerText(
    convo.chatId,
    'تراکنش موفق\nانتقال وجه کارت به کارت\nمبلغ: ۱۲۰۰۰ ریال',
  );
  assert.equal((reply as any).kind, 'receipt_photo_required');
  assert.match(outputs.join(''), /عکس/);
  assert.equal(messages.length, 0);
  assert.equal(convo.receiptOrderId, 'o');
});

it('database failures in receipt processing never reach the customer', async () => {
  const { bot, convo, outputs, receipts } = fixture();
  receipts.submitReceipt = async () => {
    throw new Error('Prisma 22P02 NEEDS_REVIEW');
  };
  await bot.handleMessengerPhoto(convo.chatId, { buffer: Buffer.from([255, 216, 255]), mimeType: 'image/jpeg' });
  assert.doesNotMatch(outputs.join(''), /Prisma|22P02|NEEDS_REVIEW/);
});

it('a Rubika inline action never appears as a message even for a stale menu', async () => {
  const { webhook, convo, messages } = fixture();
  process.env.RUBIKA_WEBHOOK_SECRET = 'fixture';
  convo.interactiveState = { messageId: '8', nonce: '123456789abc', actions: ['menu:home'] };
  await webhook.rubikaInline('fixture', {
    update: { chat_id: 'u', inline_message: { chat_id: 'u', aux_data: { button_id: 'i:123456789abc:8' } } },
  });
  assert.deepEqual(messages, []);
});

it('receipt button survives a text retry and binds the next photo to that shop, chat and order', async () => {
  const { bot, db, convo, outputs, receipts } = fixture();
  const id = '123456789abc';
  convo.interactiveState = {
    messageId: '8',
    nonce: id,
    actions: ['pay:receipt:o', 'pay:amount:o', 'pay:card:o:m:1', 'pay:receipt:foreign'],
  };
  const click = (n: number) => bot.handleMessengerCallback(convo.chatId, 'i:' + id + ':' + n, '8');
  await click(3);
  assert.equal(convo.receiptOrderId, null);
  await click(1);
  assert.equal(outputs.at(-1), '20000');
  await click(2);
  assert.equal(outputs.at(-1), '1234567890123456');
  await click(0);
  assert.equal(convo.receiptOrderId, 'o');
  await bot.handleMessengerText(convo.chatId, 'رسید');
  assert.match(outputs.at(-1)!, /عکس/);
  let where: any;
  db.order.findMany = async (query: any) => {
    where = query.where;
    return [{ id: 'o', code: 'FY-TEST', total: 20000 }];
  };
  const image = { buffer: Buffer.from([255, 216, 255]), mimeType: 'image/jpeg' };
  let received: any;
  receipts.submitReceipt = async (...args: any[]) => {
    received = args;
    return { verdict: 'NEEDS_REVIEW', reason: 'بررسی' };
  };
  await bot.handleMessengerPhoto(convo.chatId, image);
  assert.deepEqual(where, { shopId: 's', chatId: 'rubika:u', status: 'AWAITING_PAYMENT', id: 'o' });
  assert.deepEqual(received, ['s', 'o', image]);
  assert.equal(convo.receiptOrderId, null);
  assert.match(outputs.at(-1)!, /بررسی/);
});

it('a direct photo with two pending invoices asks for a choice instead of processing the wrong order', async () => {
  const { bot, db, convo, mock, receipts } = fixture();
  db.order.findMany = async () => ['first', 'second'].map((id) => ({ id, code: id, total: 1000 }));
  let choices: any;
  mock.sendWithButtons = async (_id: string, _text: string, buttons: any) => {
    choices = buttons;
    return true;
  };
  let calls = 0;
  receipts.submitReceipt = async () => {
    calls++;
    return { verdict: 'REJECTED', reason: 'test' };
  };
  await bot.handleMessengerPhoto(convo.chatId, { buffer: Buffer.from([255, 216, 255]), mimeType: 'image/jpeg' });
  assert.deepEqual(
    choices.flat().map((button: any) => button.data),
    ['pay:receipt:first', 'pay:receipt:second'],
  );
  assert.equal(calls, 0);
});

for (const platform of ['bale', 'rubika'] as const) {
  it(platform + ' edits a step, removes only the consumed input and keeps form data out of chat', async (t) => {
    const { convo, webhook, messages } = fixture(platform + ':7');
    process.env.BALE_WEBHOOK_SECRET = process.env.RUBIKA_WEBHOOK_SECRET = 'fixture';
    process.env.BALE_BOT_TOKEN = process.env.RUBIKA_BOT_TOKEN = 'fixture';
    convo.draft = { step: 'name', variantId: 'v', title: 'کتاب', price: 10, quantity: 1 };
    convo.interactiveState = { messageId: '8', nonce: '123456789abc', actions: ['flow:back'] };
    const requests: any[] = [];
    t.mock.method(globalThis, 'fetch', async (url: string, init: any) => {
      requests.push({ method: url.split('/').pop(), body: JSON.parse(init.body) });
      return Response.json({ status: 'OK', ok: true, result: true });
    });
    const text = 'مریم رضایی';
    await webhook[platform](
      'fixture',
      platform === 'bale'
        ? { message: { chat: { id: 7, type: 'private' }, message_id: 9, text } }
        : { update: { chat_id: '7', new_message: { message_id: '9', text } } },
    );
    assert.equal(convo.draft.name, text);
    assert.equal(convo.draft.step, 'phone');
    assert.deepEqual(messages, []);
    assert.equal(requests[0].method, 'editMessageText');
    assert.equal(String(requests[0].body.message_id), '8');
    assert.deepEqual(
      requests.filter((r) => r.method === 'deleteMessage').map((r) => String(r.body.message_id)),
      ['9'],
    );
  });

  it(platform + ' delivers an invoice without persisting plaintext card details in the menu', async (t) => {
    const { mock, convo } = fixture(platform + ':7');
    process.env.BALE_BOT_TOKEN = process.env.RUBIKA_BOT_TOKEN = 'fixture';
    let body: any;
    t.mock.method(globalThis, 'fetch', async (_url: string, init: any) => {
      body = JSON.parse(init.body);
      return Response.json({ status: 'OK', ok: true, result: { message_id: 8 }, data: { message_id: '8' } });
    });
    const result = await mock.finishOrder(convo, { variantId: 'v', title: 'کتاب', price: 20000, quantity: 1 });
    assert.equal(result.kind, 'order_created');
    assert.doesNotMatch(JSON.stringify(convo.interactiveState), /1234567890123456/);
    if (platform === 'bale') {
      const buttons = body.reply_markup.inline_keyboard.flat();
      assert.equal(buttons.length, 3);
      assert.equal(buttons[1].copy_text.text, '20000');
      assert.equal(buttons[2].copy_text.text, '1234567890123456');
    } else {
      assert.equal(body.inline_keypad.rows.flatMap((row: any) => row.buttons).length, 3);
      assert.deepEqual(convo.interactiveState.actions, ['pay:receipt:o', 'pay:amount:o', 'pay:card:o:m:1']);
    }
  });
}

it('Telegram getFile downloads the largest photo and ignores its text caption', async (t) => {
  const { bot, db, convo, mock, receipts } = fixture('7');
  process.env.TELEGRAM_BOT_TOKEN = 'fixture';
  process.env.TELEGRAM_API_BASE = 'https://api.telegram.org';
  db.telegramUpdate = { create: async () => ({}) };
  mock.ownerChannel = async () => null;
  convo.receiptOrderId = 'o';
  let fileId = '',
    mimeType = '';
  t.mock.method(globalThis, 'fetch', async (url: string, init: any) => {
    if (String(url).endsWith('/getFile')) {
      fileId = JSON.parse(init.body).file_id;
      return Response.json({ ok: true, result: { file_path: 'photos/receipt.jpg' } });
    }
    return new Response(new Uint8Array([255, 216, 255, 1, 2]), { headers: { 'content-type': 'image/jpeg' } });
  });
  receipts.submitReceipt = async (...args: any[]) => {
    mimeType = args[2].mimeType;
    return { verdict: 'NEEDS_REVIEW', reason: 'test' };
  };
  const reply = await bot.handleUpdate({
    update_id: 3,
    message: {
      chat: { id: 7, type: 'private' },
      date: 1,
      message_id: 7,
      caption: 'پرداخت',
      photo: [
        { file_id: 'small', file_size: 10 },
        { file_id: 'large', file_size: 100 },
      ],
    },
  });
  assert.equal(fileId, 'large');
  assert.equal(mimeType, 'image/jpeg');
  assert.equal(reply.status === 'handled' && reply.kind, 'receipt_needs_review');
});

it('admin model receives current seller prompts, store name, FAQ and history in one call', async () => {
  const { shopReply } = await import('../src/ai/shop-reply');
  const db: any = {
    assistantPrompt: {
      findMany: async () => [
        { tab: 'tone', version: 2, content: 'نسخهٔ جدید {shop_name}' },
        { tab: 'tone', version: 1, content: 'نسخهٔ قدیمی' },
      ],
    },
    knowledgeItem: {
      findMany: async () => [{ question: 'پست', answer: 'با پست ارسال می‌کنیم.', keywords: 'ارسال' }],
    },
  };
  const prompts = await new AssistantService(db, {} as never).prompts('s');
  assert.match(prompts.role.content, /^# Role, Identity and Responsibilities/);
  assert.match(prompts.flow.content, /^# Conversation and Request Handling/);
  assert.equal(prompts.tone.content, 'نسخهٔ جدید {shop_name}');
  assert.equal(prompts.tone.isDefault, false);
  const generations: string[][] = [];
  const ai: any = {
    enabled: true,
    model: 'fixture',
    complete: async (system: string, user: string) => {
      generations.push([system, user]);
      return 'بسته را با پست برای شما می‌فرستیم.';
    },
  };
  const result = await shopReply({
    db,
    shopId: 's',
    chatId: 'rubika:u',
    ai,
    shop: {
      name: 'باران',
      payment: '',
      shipping: '',
      workingHours: '',
      handoffMessage: '',
    },
    products: [],
    text: 'ارسال چطوره؟',
    rule: { kind: 'clarify', text: 'راهنمایی بفرمایید.' },
    history: [{ direction: 'in', text: 'تهران هستم' }],
  });
  assert.equal(result.source, 'ai_answer');
  assert.equal(generations.length, 1);
  assert.match(generations[0][0], /assistant for "باران", specializing in "باران"/);
  assert.match(generations[0][0], /نسخهٔ جدید باران/);
  assert.doesNotMatch(generations[0][0], /نسخهٔ قدیمی|نام فروشگاه|\{shop_name\}/);
  assert.match(generations[0][1], /با پست ارسال می‌کنیم/);
  assert.match(generations[0][1], /تهران هستم/);
});

it('guards the live assistant against duplicate replies, invented prices and generation during checkout', async () => {
  const { shopReply } = await import('../src/ai/shop-reply');
  const { DEFAULT_PROMPTS } = await import('../src/assistant/assistant.service');
  assert.ok(DEFAULT_PROMPTS.tone.startsWith('# Tone and Response Style'));
  assert.ok(DEFAULT_PROMPTS.flow.includes('After a successful handoff, say exactly'));
  let attempts = 0,
    answer = 'ارسال با پست انجام می‌شود.';
  const params: any = {
    db: { assistantPrompt: { findMany: async () => [] }, knowledgeItem: { findMany: async () => [] } },
    ai: {
      enabled: true,
      complete: async () => {
        attempts++;
        return answer;
      },
    },
    shopId: 's',
    shop: { name: 'باران', payment: '', shipping: 'با پست', workingHours: '', handoffMessage: '' },
    text: 'شرایط ارسال',
    products: [],
    rule: { kind: 'answer', text: 'بسته با پست فرستاده می‌شود.' },
    history: [{ direction: 'out', text: answer }],
  };
  assert.notEqual((await shopReply(params)).text, answer);
  answer = 'ارسال ۹۹۰۰۰ تومان است.';
  assert.equal((await shopReply(params)).source, 'rules');
  params.rule.kind = 'order';
  assert.equal((await shopReply(params)).source, 'rules');
  assert.equal(attempts, 2);
});

it('Rubika accepts direct inline payloads, and deduplicates messages without update_id', async () => {
  const { webhook, mock } = fixture('rubika:7');
  process.env.RUBIKA_WEBHOOK_SECRET = 'fixture';
  const actions: string[] = [];
  mock.handleMessengerCallback = async (_chat: string, action: string) => actions.push(action);
  mock.handleMessengerText = async (_chat: string, text: string) => actions.push(text);
  await webhook.rubikaInline('fixture', {
    chat_id: '7',
    message_id: '10',
    aux_data: { button_id: 'i:123456789abc:0' },
  });
  await webhook.rubikaInline('fixture', {
    chat_id: '7',
    message_id: '10',
    aux_data: { button_id: 'i:123456789abc:1' },
  });
  const body = { update: { chat_id: '7', new_message: { message_id: '11', text: 'سلام' } } };
  await webhook.rubika('fixture', body);
  await webhook.rubika('fixture', body);
  assert.deepEqual(actions, ['i:123456789abc:0', 'i:123456789abc:1', 'سلام']);
});

it('paid store limits apply when the bot reuses plan metadata; navigation does not fetch pricing', async () => {
  const { SubscriptionsService } = await import('../src/subscriptions/subscriptions.service');
  const plan = { name: 'test', dailyMessageLimit: 1, monthlyMessageLimit: 10 };
  const db: any = {
    shop: { findUniqueOrThrow: async () => ({ trialEndsAt: null, subscriptions: [{ plan }] }) },
    chatMessage: { count: async () => 1 },
  };
  const subscriptions = new SubscriptionsService(db, {} as never, {} as never);
  const access = await subscriptions.botAccess('s');
  assert.equal(access.active, true);
  assert.equal(await subscriptions.aiLimitExceeded('s', access.plan), true);
  db.shop.findUniqueOrThrow = async () => ({ trialEndsAt: null, subscriptions: [] });
  assert.equal((await subscriptions.botAccess('s')).active, false);
});
