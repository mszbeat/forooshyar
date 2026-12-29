import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BaleAdapter,
  RubikaAdapter,
  extractShopCode,
  extractButtonClick,
  verifyWebhookSecret,
} from '../src/channels/channel-adapters';

describe('Messenger webhook secret (Bale/Rubika shared bot)', () => {
  it('accepts the exact secret', () => {
    assert.equal(verifyWebhookSecret('s3cr3t-value-1234567890', 's3cr3t-value-1234567890'), true);
  });

  it('rejects a wrong secret of the same length', () => {
    assert.equal(verifyWebhookSecret('s3cr3t-value-1234567890', 's3cr3t-value-123456789X'), false);
  });

  it('rejects a different-length secret', () => {
    assert.equal(verifyWebhookSecret('short', 'much-longer-secret'), false);
  });

  it('rejects when no secret is configured (empty expected)', () => {
    assert.equal(verifyWebhookSecret('', ''), false);
    assert.equal(verifyWebhookSecret('', 'anything'), false);
  });
});

describe('Shop code extraction from /start deep link', () => {
  it('extracts the code from "/start <code>"', () => {
    assert.equal(extractShopCode('/start abc123'), 'abc123');
  });

  it('extracts the code without the leading slash', () => {
    assert.equal(extractShopCode('start shop-42_X'), 'shop-42_X');
  });

  it('returns empty for a plain message', () => {
    assert.equal(extractShopCode('سلام، قیمت این مدل چنده؟'), '');
  });

  it('returns empty for a bare /start without a code', () => {
    assert.equal(extractShopCode('/start'), '');
  });

  it('returns empty when extra text follows the code', () => {
    assert.equal(extractShopCode('/start abc123 سلام'), '');
  });
});

describe('Bale update normalization', () => {
  it('normalizes a Telegram-like update', () => {
    const message = BaleAdapter.normalize({
      update_id: 42,
      message: {
        message_id: 1,
        from: { id: 7, first_name: 'علی', username: 'ali' },
        chat: { id: 99 },
        text: '/start shopcode1',
      },
    });
    assert.ok(message);
    assert.equal(message.platform, 'BALE');
    assert.equal(message.chatId, '99');
    assert.equal(message.text, '/start shopcode1');
    assert.equal(message.senderName, 'علی');
    assert.equal(message.senderUsername, 'ali');
    assert.equal(message.updateId, '42');
  });

  it('normalizes Bale callback_query button clicks', () => {
    assert.deepEqual(extractButtonClick('BALE', {
      callback_query: { data: 'flow:q:2', message: { chat: { id: 88 } } }, update_id: 9,
    }), { chatId: '88', data: 'flow:q:2', updateId: '9' });
  });

  it('returns null when there is no chat id', () => {
    assert.equal(BaleAdapter.normalize({ update_id: 1, message: {} }), null);
  });
});

describe('Rubika update normalization', () => {
  it('normalizes the official Rubika webhook shape and extracts deep-link start_id', () => {
    const message = RubikaAdapter.normalize({
      update_id: 'u1',
      update: {
        type: 'NewMessage',
        chat_id: 'c1',
        new_message: {
          sender_id: 'user-1',
          text: '',
          aux_data: { start_id: 'shop-42_X' },
        },
      },
    });
    assert.ok(message);
    assert.equal(message.platform, 'RUBIKA');
    assert.equal(message.chatId, 'c1');
    assert.equal(message.text, '/start shop-42_X');
    assert.equal(message.startCode, 'shop-42_X');
    assert.equal(message.senderUsername, '');
    assert.equal(message.updateId, 'u1');
  });

  it('normalizes a regular Rubika message from the official update envelope', () => {
    const message = RubikaAdapter.normalize({
      update_id: 'u2',
      update: {
        type: 'NewMessage',
        chat_id: 'c2',
        new_message: { sender_id: 'user-2', text: 'سلام' },
      },
    });
    assert.ok(message);
    assert.equal(message.chatId, 'c2');
    assert.equal(message.text, 'سلام');
  });

  it('normalizes Rubika inline keypad click events', () => {
    assert.deepEqual(extractButtonClick('RUBIKA', {
      update_id: 'u3', update: { chat_id: 'chat-3', inline_message: { chat_id: 'chat-3', aux_data: { button_id: 'ord:variant-1' } } },
    }), { chatId: 'chat-3', data: 'ord:variant-1', updateId: 'u3' });
  });

  it('sends Rubika messages through the v3 token-scoped API endpoint', async () => {
    const originalFetch = globalThis.fetch;
    let requestedUrl = '';
    let requestBody = '';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      requestedUrl = String(input);
      requestBody = String(init?.body ?? '');
      return new Response(JSON.stringify({ status: 'OK' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    try {
      const result = await new RubikaAdapter('token-123').send({ chatId: 'chat-1', text: 'سلام' });
      assert.deepEqual(result, { ok: true });
      assert.equal(requestedUrl, 'https://botapi.rubika.ir/v3/token-123/sendMessage');
      assert.deepEqual(JSON.parse(requestBody), { chat_id: 'chat-1', text: 'سلام' });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('strips escaped HTML formatting from Rubika message bodies', async () => {
    const originalFetch = globalThis.fetch;
    let requestBody = '';
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBody = String(init?.body ?? '');
      return new Response(JSON.stringify({ status: 'OK' }), { status: 200 });
    }) as typeof fetch;
    try {
      await new RubikaAdapter('token').send({ chatId: 'chat-1', text: '🛍 &amp;lt;b&amp;gt;Title&amp;lt;/b&amp;gt;', parseMode: 'HTML' });
      assert.equal(JSON.parse(requestBody).text, '🛍 Title');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('sends clickable Rubika inline keypad buttons with stable callback ids', async () => {
    const originalFetch = globalThis.fetch;
    let requestBody = '';
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBody = String(init?.body ?? '');
      return new Response(JSON.stringify({ status: 'OK' }), { status: 200 });
    }) as typeof fetch;
    try {
      const result = await new RubikaAdapter('token').send({
        chatId: 'chat-1', text: 'انتخاب محصول', buttons: [[{ text: 'کالا', data: 'p:123' }]],
      });
      assert.deepEqual(result, { ok: true });
      const body = JSON.parse(requestBody);
      assert.deepEqual(body.inline_keypad.rows[0].buttons[0], { id: 'p:123', type: 'Simple', button_text: 'کالا' });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('returns null when there is no chat id', () => {
    assert.equal(RubikaAdapter.normalize({ message: {} }), null);
  });
});

describe('Messenger receipt attachment support', () => {
  it('extracts the highest-quality Bale photo file id', () => {
    const message = BaleAdapter.normalize({ update_id: 4, message: {
      chat: { id: 9 }, photo: [{ file_id: 'small', file_size: 100 }, { file_id: 'large', file_size: 900 }],
    } });
    assert.equal(message?.hasPhoto, true);
    assert.equal(message?.photoFileId, 'large');
  });

  it('extracts a Rubika image attachment file id', () => {
    const message = RubikaAdapter.normalize({ update: {
      chat_id: 'c9', new_message: { file: { file_id: 'receipt-1', file_name: 'receipt.jpg', type: 'Image' } },
    } });
    assert.equal(message?.hasPhoto, true);
    assert.equal(message?.photoFileId, 'receipt-1');
  });

  it('downloads a Rubika photo via its official getFile download_url', async () => {
    const originalFetch = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      if (calls.length === 1) return new Response(JSON.stringify({ status: 'OK', data: { download_url: 'https://files.rubika.ir/r/receipt.jpg' } }), { status: 200 });
      return new Response(new Uint8Array([0xff, 0xd8, 0xff]), { status: 200, headers: { 'content-type': 'image/jpeg' } });
    }) as typeof fetch;
    try {
      const image = await new RubikaAdapter('token-1').downloadPhoto('file-1');
      assert.equal(image.mimeType, 'image/jpeg');
      assert.equal(image.buffer.length, 3);
      assert.equal(calls[0], 'https://botapi.rubika.ir/v3/token-1/getFile');
    } finally { globalThis.fetch = originalFetch; }
  });

  it('strips raw and escaped HTML tags from Bale outbound text', async () => {
    const originalFetch = globalThis.fetch;
    let payload: Record<string, unknown> = {};
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      payload = JSON.parse(String(init?.body ?? '{}'));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;
    try {
      await new BaleAdapter('token-1').send({ chatId: 'chat-1', text: '&lt;b&gt;سفارش شما ساخته شد&lt;/b&gt;', parseMode: 'HTML' });
      assert.equal(payload.text, 'سفارش شما ساخته شد');
      assert.equal(payload.parse_mode, undefined);
    } finally { globalThis.fetch = originalFetch; }
  });
});

describe('Native inline message updates', () => {
  it('recognizes a StartedBot event with the referral at update root', () => {
    const value=RubikaAdapter.normalize({update:{type:'StartedBot',chat_id:'c1',start_id:'shopcode1'}});
    assert.equal(value?.startCode,'shopcode1');
    assert.equal(value?.started,true);
    assert.equal(value?.text,'/start shopcode1');
  });
  it('edits both Rubika text and keypad on the original message', async () => {
    const original=globalThis.fetch;
    const calls:{url:string;body:any}[]=[];
    globalThis.fetch=(async (url,init)=>{
      calls.push({url:String(url),body:JSON.parse(String(init?.body))});
      return new Response(JSON.stringify({status:'OK'}));
    }) as typeof fetch;
    try{
      const result=await new RubikaAdapter('token').edit('msg1',{chatId:'chat1',text:'<b>نام کامل</b>',buttons:[[{text:'بازگشت',data:'i:123:0'}]]});
      assert.equal(result.ok,true);
      assert.equal(calls.length,2);
      assert.match(calls[0].url,/editMessageText$/);
      assert.match(calls[1].url,/editMessageKeypad$/);
      assert.equal(calls[0].body.message_id,'msg1');
      assert.equal(calls[1].body.message_id,'msg1');
      assert.equal(calls[1].body.inline_keypad.rows[0].buttons[0].id,'i:123:0');
    }finally{globalThis.fetch=original;}
  });
  it('edits Bale message text and inline keyboard in one request', async () => {
    const original=globalThis.fetch;
    globalThis.fetch=(async (url,init)=>{
      assert.match(String(url),/editMessageText$/);
      const body=JSON.parse(String(init?.body));
      assert.equal(body.message_id,34);
      assert.equal(body.reply_markup.inline_keyboard[0][0].callback_data,'i:123:0');
      return new Response(JSON.stringify({ok:true}));
    }) as typeof fetch;
    try{assert.equal((await new BaleAdapter('token').edit('34',{chatId:'chat1',text:'نام کامل',buttons:[[{text:'بازگشت',data:'i:123:0'}]]})).ok,true);}
    finally{globalThis.fetch=original;}
  });
});

describe('Shared bot routing and menu revisions', () => {
  it('routes a Rubika start_id and plain text with one connected store without relying on Telegram activation', async () => {
    const {MessengerWebhookController}=await import('../src/channels/messenger.webhook.controller');
    const old=process.env.RUBIKA_WEBHOOK_SECRET;
    process.env.RUBIKA_WEBHOOK_SECRET='test-secret';
    const calls:unknown[][]=[];
    const channel={shopId:'shop1',code:'shopcode1'};
    const db={
      channel:{findFirst:async ({where}:any)=>{assert.equal(where.active,undefined);return where.code===channel.code?channel:null;},findMany:async()=>[channel]},
      telegramConversation:{findFirst:async()=>null,upsert:async ({create}:any)=>{assert.equal(create.shopId,'shop1');}},
    };
    const handler=new MessengerWebhookController(db as never,{} as never,{
      handleMessengerStart:async (...args:unknown[])=>{calls.push(args);},
      handleMessengerText:async (...args:unknown[])=>{calls.push(args);},
    } as never);
    try{
      await handler.rubika('test-secret',{update:{type:'StartedBot',chat_id:'c1',start_id:'shopcode1'}});
      await handler.rubika('test-secret',{update:{type:'NewMessage',chat_id:'c1',new_message:{text:'سلام'}}});
      assert.equal(calls.length,2);
      assert.deepEqual(calls[0],['rubika:c1','shopcode1','','']);
      assert.deepEqual(calls[1],['rubika:c1','سلام']);
    }finally{if(old===undefined)delete process.env.RUBIKA_WEBHOOK_SECRET;else process.env.RUBIKA_WEBHOOK_SECRET=old;}
  });

  it('edits native Bale menu, keeps the anchor and ignores the obsolete callback', async () => {
    const {TelegramService}=await import('../src/telegram/telegram.service');
    const {Prisma}=await import('@prisma/client');
    const old=process.env.BALE_BOT_TOKEN;
    const fetchOld=globalThis.fetch;
    process.env.BALE_BOT_TOKEN='test-token';
    const conversation:any={id:'conversation1',shopId:'shop1',chatId:'bale:1',firstName:'',draft:null,interactiveState:null,humanTakeover:false};
    const assign=(data:any)=>{if('interactiveState' in data)conversation.interactiveState=data.interactiveState===Prisma.DbNull?null:data.interactiveState;if('draft' in data)conversation.draft=null;};
    const db={telegramConversation:{
      findFirst:async()=>({...conversation}),
      update:async ({data}:any)=>{assign(data);return conversation;},
      updateMany:async ({where,data}:any)=>{
        const equal=where.interactiveState.equals===Prisma.DbNull?null:where.interactiveState.equals;
        if(JSON.stringify(equal)!==JSON.stringify(conversation.interactiveState))return {count:0};
        assign(data);return {count:1};
      },
    },shop:{findUniqueOrThrow:async()=>({name:'فروشگاه آزمایشی'})}};
    const service=new TelegramService(db as never,{} as never,{} as never,{} as never,{} as never,{} as never,{botAccess:async()=>({active:true})} as never,{} as never,{} as never);
    const methods:string[]=[];
    globalThis.fetch=(async (url,init)=>{
      const method=String(url).split('/').pop()!;
      methods.push(method);
      const body=JSON.parse(String(init?.body));
      if(method==='editMessageText')assert.equal(body.message_id,81);
      return new Response(JSON.stringify({ok:true,result:{message_id:81}}));
    }) as typeof fetch;
    try{
      await (service as any).sendWithButtons('bale:1','منوی اولیه',[[{text:'منو',data:'menu:home'}]]);
      const initial=conversation.interactiveState;
      assert.equal(initial.messageId,'81');
      const callback='i:'+initial.nonce+':0';
      const first=await service.handleMessengerCallback('bale:1',callback,'81');
      assert.equal(first.status,'handled');
      assert.equal(conversation.interactiveState.messageId,'81');
      assert.notEqual(conversation.interactiveState.nonce,initial.nonce);
      const stale=await service.handleMessengerCallback('bale:1',callback,'81');
      assert.deepEqual(stale,{status:'ignored',reason:'stale_menu'});
      assert.deepEqual(methods,['sendMessage','editMessageText']);
    }finally{globalThis.fetch=fetchOld;if(old===undefined)delete process.env.BALE_BOT_TOKEN;else process.env.BALE_BOT_TOKEN=old;}
  });
});
