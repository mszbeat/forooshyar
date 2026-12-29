import { findSellerMessage, type ReplyReference } from '../chat/seller-reply';
import { itemSummarySelect, orderItems, receiptChoice } from '../orders/order-summary';
import { variantSpec } from '../catalog/variant-combinations';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { DiscountError } from '../discounts/discounts';
import { BadRequestException, ConflictException, forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { OrderStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { AuditService } from '../logging/audit.service';
import { discover, type CatalogProduct } from '../catalog/discovery';
import { AiService } from '../ai/ai.service';
import { OrdersService } from '../orders/orders.service';
import { ShopPaymentMethodsService } from '../payments/shop-payment-methods.service';
import { type BotButton, answerIntent, clarifyProducts, composeReply, describeProduct, type BrainShop, productButtons } from './brain';
import { shopReply, handoffConfirmation } from '../ai/shop-reply';
import { MAX_CLARIFY_ROUNDS, type IntentId } from './understanding';
import { applyInput, draftTitle, escapeHtml, fullAddress, promptFor, startDraft, type OrderDraft } from './order-flow';
import { readTelegramConfig, splitMessage, TelegramClient, type ReplyMarkup } from './telegram.client';
import { actionOf, BOT_COMMANDS, helpText, welcomeText } from './menu';
import { isDeliveryConfirmation } from './delivery';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { CartService } from '../orders/cart.service';
import { ReceiptsService } from '../orders/receipts.service';
import { pickDefaultMethod, shippingCostFor } from '../orders/shipping';
import { InstagramService } from '../instagram/instagram.service';
import { routedConversation } from '../channels/webhook-timing';
import { invoiceButtons, isTextReceipt, photoPrompt } from '../orders/checkout';
import { BaleAdapter, RubikaAdapter, inlineButton, largestPhotoId } from '../channels/channel-adapters';

type TelegramChat = { id: number | string; type?: string; username?: string; first_name?: string };
/** پیامی که این پیام پاسخش است؛ برای «پاسخ فروشنده به مشتری» لازم است. */
type TelegramQuoted = { message_id: number; text?: string; caption?: string; from?: TelegramUser };
type TelegramUser = { id: number | string; is_bot?: boolean; username?: string; first_name?: string };

export type IncomingMessage = {
  message_id: number;
  date: number;
  text?: string;
  /** زیرنویس عکس/ویدیو؛ برای پست فوروارد‌شده معمولاً همین متن دارد. */
  caption?: string;
  chat: TelegramChat;
  from?: TelegramUser;
  /** Bot API 7+: منبع فوروارد */
  forward_origin?: { type: string; chat?: { title?: string; username?: string }; sender_user?: TelegramUser; sender_user_name?: string };
  /** فیلدهای قدیمی فوروارد؛ بعضی کلاینت‌ها/نسخه‌ها هنوز همین را می‌فرستند. */
  forward_from?: TelegramUser;
  forward_from_chat?: { title?: string; username?: string };
  forward_sender_name?: string;
  forward_date?: number;
  photo?: unknown[];
  video?: unknown;
  document?: unknown;
  voice?: unknown;
  sticker?: unknown;
  location?: unknown;
  contact?: unknown;
  reply_to_message?: TelegramQuoted;
};

export type IncomingCallback = {
  id: string;
  from: TelegramUser;
  data?: string;
  message?: { message_id: number | string; chat: TelegramChat };
};

type MenuState = { messageId: string; nonce: string; actions: string[]; busyUntil?: number };
type MenuScope = { chatId: string; conversationId: string; anchor: string; committed?: boolean };
const homeButtons: BotButton[][] = [
  [{text:'🛍 محصولات',data:'menu:catalog'},{text:'🛒 سبد خرید',data:'cart:view'}],
  [{text:'🚚 ارسال',data:'cl:shipping'},{text:'💳 پرداخت',data:'cl:payment'}],
  [{text:'🕒 ساعت کاری',data:'cl:hours'},{text:'↩️ مرجوعی',data:'cl:returns'}],
  [{text:'سفارش‌های من',data:'menu:orders'},{text:'صحبت با فروشنده',data:'menu:human'}],
  [{text:'راهنما',data:'menu:help'}],
];
const homeBack: BotButton[] = [{text:'◀ بازگشت به منو',data:'menu:home'}];
function menuState(raw: unknown): MenuState | null {
  if (!raw || typeof raw !== 'object') return null;
  const x = raw as MenuState;
  return typeof x.messageId === 'string' && typeof x.nonce === 'string' && Array.isArray(x.actions) && x.actions.every(a=>typeof a==='string') ? x : null;
}

export type IncomingUpdate = {
  update_id: number;
  message?: IncomingMessage;
  edited_message?: unknown;
  callback_query?: IncomingCallback;
};

export type HandleResult =
  | { status: 'ignored'; reason: string }
  | { status: 'duplicate' }
  | { status: 'handled'; replies: number; kind?: string };

/**
 * منطق پردازش update های تلگرام.
 *
 * قواعدی که عمداً رعایت شده‌اند:
 *  - هر update_id فقط یک‌بار پردازش می‌شود (تلگرام اگر ۲۰۰ نگیرد دوباره می‌فرستد).
 *  - پیام مشتری هرگز اجرا نمی‌شود؛ فقط از `answerFresh` رد می‌شود که هیچ حدسی
 *    نمی‌زند و در موارد نامطمئن به فروشنده ارجاع می‌دهد.
 *  - پاسخ‌دهی به مشتری و اعلان به فروشنده از هم جدا هستند: خطای اعلان نباید
 *    پاسخ مشتری را از بین ببرد و برعکس.
 *  - چت فروشنده (ownerChat) هرگز پاسخ خودکار نمی‌گیرد.
 */
@Injectable()
export class TelegramService {
  private readonly logger = new Logger('Telegram');
  private readonly menuScope = new AsyncLocalStorage<MenuScope>();
  /**
   * کلاینت با اولین استفاده ساخته می‌شود و اگر توکن/آدرس عوض شود خودش را
   * دوباره می‌سازد. لازم است چون پنل ادمین می‌تواند توکن بات را بدون ری‌استارت
   * سرویس تغییر دهد و یک کلاینت ساخته‌شده با توکن قدیمی تا ابد کار نمی‌کرد.
   */
  private cached?: { client: TelegramClient; token: string; baseUrl: string };
  private get client(): TelegramClient {
    const config = readTelegramConfig();
    if (!this.cached || this.cached.token !== config.token || this.cached.baseUrl !== config.baseUrl) {
      this.cached = { client: new TelegramClient(config), token: config.token, baseUrl: config.baseUrl };
    }
    return this.cached.client;
  }

  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
    // چرخه‌ی عمدی و محدود: بات سفارش می‌سازد، سفارش‌ها با بات اعلان می‌دهند.
    @Inject(forwardRef(() => OrdersService)) private readonly orders: OrdersService,
    @Inject(forwardRef(() => ShopPaymentMethodsService)) private readonly paymentMethods: ShopPaymentMethodsService,
    private readonly ai: AiService,
    // رخداد زنده برای پنل: پیام تازه، سفارش تازه، تغییر وضعیت.
    private readonly realtime: RealtimeService,
    private readonly subscriptions: SubscriptionsService,
    private readonly cart: CartService,
    // InstagramService عمداً تزریق مستقیم نمی‌شود: چرخه‌ی
    // TelegramModule ↔ InstagramModule ↔ OrdersModule با forwardRef می‌شکند
    // (همان خطایی که در telegram.module.ts مستند شده). به‌جای آن، در زمان
    // صدا با ModuleRef به‌صورت lazy گرفته می‌شود (sendRestockNotice).
    private readonly moduleRef: ModuleRef,
  ) {}

  get configured(): boolean {
    return this.client.configured;
  }

  /** کد کوتاه و خوانا برای لینک دعوت؛ بدون کاراکترهای گیج‌کننده (0/O, 1/I). */
  static generateCode(length = 8): string {
    const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
    let out = '';
    for (let index = 0; index < length; index += 1) {
      out += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    return out;
  }

  /** شروع فروشگاه از لینک بله/روبیکا با همان پیام خوش‌آمد و منوی تلگرام. */
  async handleMessengerStart(chatId: string, code: string, name: string, username: string): Promise<HandleResult> {
    const message: IncomingMessage = {
      message_id: 0, date: Math.floor(Date.now() / 1000), chat: { id: chatId, first_name: name, username },
      from: { id: chatId, first_name: name, username },
    };
    return this.start(chatId, message, code);
  }

  private async conversationFor(chatId: string) {
    // Stay bound to the connected tenant selected before processing the webhook.
    const routed = routedConversation.getStore();
    if (routed?.chatId === chatId) return routed;
    return this.db.telegramConversation.findFirst({
      where: { chatId, shop: { is: { active: true } } }, orderBy: { lastSeenAt: 'desc' },
    });
  }

  private async removeOrderInput(chatId: string, id: string) {
    if (chatId.startsWith('rubika:')) {
      return new RubikaAdapter(process.env.RUBIKA_BOT_TOKEN ?? '').remove(chatId.slice(7),id);
    }
    if (!/^[1-9]\d*$/.test(id)) return;
    if (chatId.startsWith('bale:')) {
      return new BaleAdapter(process.env.BALE_BOT_TOKEN ?? '').remove(chatId.slice(5),id);
    }
    return this.client.deleteMessage(chatId,Number(id));
  }

  /** Only a reply to a persisted seller message can bypass the assistant.
   * Bot and seller share the same sender account on the customer's device. */
  async routeSellerReply(
    conversation: { id: string; shopId: string; chatId: string; firstName: string; username: string },
    ref: ReplyReference,
    text: string,
    acknowledge: (message: string) => Promise<boolean> = value => this.send(conversation.chatId, value),
  ): Promise<HandleResult | null> {
    const { id, shopId, chatId } = conversation;
    const source = await findSellerMessage(this.db, shopId, chatId, ref);
    if (!source) return null;
    if (source === 'different_shop') {
      const sent = await acknowledge('این پیام مربوط به فروشگاه دیگری است. از لینک همان فروشگاه وارد شوید و دوباره روی پیام فروشنده پاسخ بدهید.');
      return { status: 'handled', kind: 'seller_reply_different_shop', replies: Number(sent) };
    }
    const body = text.trim();
    if (!body) {
      const sent = await acknowledge('برای پاسخ به فروشنده، لطفاً پیام‌تان را به‌صورت متن روی همان پیام بفرستید.');
      return { status: 'handled', kind: 'seller_reply_text_required', replies: Number(sent) };
    }

    // Save the customer message and its quote together. Do not write the transport
    // acknowledgement as a bot response — the thread must remain unanswered.
    const saved = await this.db.$transaction(async tx => {
      await tx.telegramConversation.update({
        where: { id, shopId, chatId },
        data: { lastSeenAt: new Date(), lastReplySource: 'handoff', messageCount: { increment: 1 } },
        select: { id: true },
      });
      return tx.chatMessage.create({
        data: {
          shopId, chatId, direction: 'in', author: 'customer', text: body,
          replyToId: source.id, replyText: source.text.slice(0, 300), replyFrom: 'out', orderId: source.orderId,
        },
        select: { id: true },
      });
    }).catch(() => null);
    if (!saved) {
      this.logger.warn('Saving direct seller reply failed');
      const sent = await acknowledge('پیام شما ثبت نشد. لطفاً دوباره روی پیام فروشنده پاسخ بدهید.');
      return { status: 'handled', kind: 'seller_reply_not_saved', replies: Number(sent) };
    }
    this.realtime.emitShop(shopId, 'chat', { chatId, messageId: saved.id, author: 'customer' });
    const name = conversation.firstName || (conversation.username ? '@' + conversation.username : 'مشتری');
    const platform = chatId.startsWith('rubika:') ? 'روبیکا' : chatId.startsWith('bale:') ? 'بله'
      : chatId.startsWith('ig:') ? 'اینستاگرام' : 'تلگرام';
    const header = [
      `#گفتگو ${TelegramService.conversationCode(id)}`,
      `💬 <b>پاسخ مستقیم ${escapeHtml(name.slice(0, 100))} در ${platform}</b>`,
      `↩️ پیام شما: <i>${escapeHtml(source.text.slice(0, 300))}</i>`,
    ].join('\n');
    // Keep the thread code at the top of every part, including the one
    // carrying force_reply. Split before escaping so entities stay intact.
    const hint = 'برای پاسخ به مشتری، روی همین پیام پاسخ بزنید.';
    const parts: string[] = [];
    let part = '';
    for (const char of body) {
      const encoded = escapeHtml(char);
      if (header.length + hint.length + part.length + encoded.length + 4 > 4000) {
        parts.push(part);
        part = '';
      }
      part += encoded;
    }
    parts.push(part);
    let notified = true;
    for (const [index, chunk] of parts.entries()) {
      const last = index === parts.length - 1;
      const notice = [header, chunk, ...(last ? [hint] : [])].join('\n\n');
      if (!await this.notifyOwner(shopId, notice, last).catch(() => false)) {
        notified = false;
        break;
      }
    }
    const sent = await acknowledge(notified
      ? 'پیام شما برای فروشنده ارسال شد.'
      : 'پیام شما در پنل فروشنده ثبت شد، اما اعلان پیام‌رسان به فروشنده نرسید.');
    return { status: 'handled', kind: notified ? 'direct_seller_reply' : 'seller_inbox_only', replies: Number(sent) + Number(notified) };
  }

  /** پیام متنی از بله/روبیکا را به همان موتور سفارش و پاسخ تلگرام می‌سپارد. */
  async handleMessengerText(chatId: string, text: string, messageId?: string): Promise<HandleResult> {
    if (routedConversation.getStore()?.receiptOrderId) return this.customerMessage(chatId, text, undefined, messageId);
    const action = actionOf(text);
    if (/^\/?products$/i.test(text.trim()) || action === 'catalog' || action === 'order') return this.catalogMessage(chatId);
    if (/^\/?help$/i.test(text.trim()) || action === 'help') return this.help(chatId);
    if (/^\/?orders$/i.test(text.trim())) return this.myOrders(chatId);
    return this.customerMessage(chatId, text, undefined, messageId);
  }

  async handleMessengerPhotoError(chatId: string): Promise<void> {
    await this.send(chatId, 'نتوانستم فایل تصویر را از پیام‌رسان دریافت کنم. لطفاً رسید را دوباره به‌صورت عکس واضح (JPEG/PNG/WebP و حداکثر ۵ مگابایت) بفرستید.');
  }

  /** A selected order takes priority. Never guess between two unpaid invoices. */
  async handleMessengerPhoto(chatId: string, image: { buffer: Buffer; mimeType: string }): Promise<HandleResult> {
    const conversation = await this.conversationFor(chatId);
    if (!conversation) {
      await this.send(chatId, 'برای ثبت رسید، ابتدا از لینک فروشگاه وارد شوید و سفارش‌تان را ثبت کنید.');
      return { status: 'handled', replies: 1, kind: 'receipt_no_conversation' };
    }

    return this.processReceiptPhoto(conversation, image, (text, buttons) =>
      buttons ? this.sendWithButtons(chatId,text,buttons) : this.send(chatId,text));
  }

  async processReceiptPhoto(
    conversation: { id:string; shopId:string; chatId:string; receiptOrderId:string|null },
    image: { buffer:Buffer; mimeType:string },
    reply: (text:string, buttons?:BotButton[][]) => Promise<boolean>,
  ): Promise<HandleResult> {
    const { chatId } = conversation;
    const selected = conversation.receiptOrderId;
    const pending = await this.db.order.findMany({
      where: { shopId: conversation.shopId, chatId, status: OrderStatus.AWAITING_PAYMENT,
        ...(selected ? { id: selected } : {}) },
      orderBy: { createdAt: 'desc' }, take: 6,
      select: { id: true, code: true, total: true, items: itemSummarySelect },
    });
    if (pending.length > 1) {
      const choices = pending.map(row =>
        `${row.code} · ${row.total.toLocaleString('fa-IR')} تومان\n${orderItems(row.items)}`);
      await reply(['رسید مربوط به کدام سفارش است؟ سفارش را انتخاب کنید و عکس را دوباره بفرستید.', ...choices].join('\n\n'),
        pending.map(row => [{text:receiptChoice(row), data:'pay:receipt:' + row.id}]));
      return { status:'handled', replies:1, kind:'receipt_choose_order' };
    }
    const clearSelection = async () => {
      if (selected) await this.db.telegramConversation.updateMany({
        where:{id:conversation.id,receiptOrderId:selected},data:{receiptOrderId:null},
      });
    };
    const order = pending[0];
    if (!order) {
      await clearSelection();
      await reply('سفارشِ در انتظار پرداختی برای این گفتگو پیدا نشد. اگر سفارش تازه ثبت کرده‌اید، کد سفارش را برای فروشنده بفرستید.');
      return { status: 'handled', replies: 1, kind: 'receipt_no_pending_order' };
    }

    try {
      // Acknowledge immediately so the customer knows the image arrived while
      // OCR/vision and deterministic bank/order checks run.
      const items = orderItems(order.items);
      await reply(`🧾 تصویر رسید سفارش ${order.code} دریافت شد.\n${items}\nدر حال بررسی مبلغ و کارت مقصد هستم.`);
      const receipts = this.moduleRef.get(ReceiptsService, { strict: false });
      const result = await receipts.submitReceipt(conversation.shopId, order.id, image);
      if (result.verdict !== 'REJECTED') await clearSelection().catch(() => this.logger.warn('Receipt state cleanup failed'));
      this.realtime.emitShop(conversation.shopId, 'order', { id:order.id, reason:'receipt' });
      const channel = await this.db.channel.findFirst({ where: { shopId: conversation.shopId, active: true }, select: { ownerChat: true } }).catch(() => null);
      if (channel?.ownerChat?.trim()) {
        const label = result.verdict === 'CONFIRMED' ? 'پرداخت با پیش‌فاکتور تطبیق و تأیید شد' : result.verdict === 'REJECTED' ? 'رسید با سفارش تطبیق نداشت' : 'رسید نیازمند بررسی دستی است';
        await this.send(channel.ownerChat.trim(), [
          `🧾 رسید پرداخت سفارش <b>${escapeHtml(order.code)}</b> دریافت شد.`,
          `مبلغ سفارش: <b>${order.total.toLocaleString('fa-IR')} تومان</b>`,
          `نتیجه بررسی تصویر با هوش مصنوعی و کنترل‌های بانکی: <b>${label}</b>.`,
          `جزئیات: ${escapeHtml(result.reason)}`,
          result.verdict === 'CONFIRMED' ? 'پرداخت ثبت شده است؛ لطفاً برای آماده‌سازی و پیگیری سفارش اقدام کنید.' : 'لطفاً رسید را در پنل بررسی و وضعیت سفارش را پیگیری کنید.',
        ].join('\n'));
      }
      const customerText = result.verdict === 'CONFIRMED'
        ? `✅ رسید سفارش ${order.code} با مبلغ پیش‌فاکتور تطبیق و پرداخت تأیید شد. وضعیت سفارش را از «سفارش‌های من» ببینید.`
        : result.verdict === 'REJECTED'
          ? `⚠️ رسید سفارش ${order.code} با اطلاعات سفارش تطبیق نداشت. لطفاً مبلغ/کارت مقصد را بررسی و رسید صحیح را ارسال کنید.`
          : `🕒 رسید سفارش ${order.code} دریافت شد، اما برای تأیید قطعی نیاز به بررسی فروشنده دارد. رسید در صف بررسی فروشگاه است.`;
      await reply([customerText, items].join('\n'));
      return { status: 'handled', replies: 1, kind: `receipt_${result.verdict.toLowerCase()}` };
    } catch (error) {
      this.logger.warn('Receipt processing failed: ' + (error instanceof Error ? error.name : 'unknown'));
      await reply('بررسی رسید انجام نشد. اگر قبلاً رسید را فرستاده‌اید، وضعیت را در «سفارش‌های من» ببینید یا با فروشنده تماس بگیرید.');
      return { status: 'handled', replies: 1, kind: 'receipt_error' };
    }
  }

  /** کلیک دکمه‌ی بله/روبیکا از همان callbackهای کاتالوگ و فلو سفارش استفاده می‌کند. */
  async handleMessengerCallback(chatId: string, data: string, messageId?: string): Promise<HandleResult> {
    return this.handleCallback({ id: 'messenger-callback', from: { id: chatId }, data, message: { message_id: messageId ?? '', chat: { id: chatId } } });
  }

  async handleUpdate(update: IncomingUpdate): Promise<HandleResult> {
    if (!Number.isInteger(update?.update_id)) return { status: 'ignored', reason: 'bad_update' };

    // idempotency: درج اتمیک؛ فقط خطای «تکراری» یعنی تلگرام دوباره فرستاده.
    // هر خطای دیگری (مثلاً دیتابیس در دسترس نیست) نباید به‌عنوان duplicate
    // گزارش شود؛ وگرنه پیام‌ها بی‌صدا گم می‌شوند و لاگ می‌گوید همه‌چیز خوب است.
    try {
      await this.db.telegramUpdate.create({ data: { updateId: BigInt(update.update_id) } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return { status: 'duplicate' };
      }
      this.logger.error(`ثبت update ${update.update_id} ناموفق: ${error instanceof Error ? error.message : 'unknown'}`);
      return { status: 'ignored', reason: 'persist_failed' };
    }

    // دکمه‌های inline (انتخاب محصول، مراحل سفارش) در callback_query می‌آیند، نه message.
    if (update.callback_query) return this.handleCallback(update.callback_query);

    const message = update.message;
    if (!message?.chat) return { status: 'ignored', reason: 'unsupported_type' };
    if (message.from?.is_bot) return { status: 'ignored', reason: 'from_bot' };

    const chatId = String(message.chat.id);
    // پست فوروارد‌شده معمولاً text ندارد و متنش در caption است.
    const text = (message.text ?? message.caption ?? '').trim();
    const forwarded = TelegramService.forwardSource(message);

    const command = /^\/(start|help|link|stop|orders|products|reply|chat)(?:@\w+)?(?:\s+([\s\S]+))?$/u.exec(text);

    // دستورهای مربوط به «ورود به فروشگاه» همیشه اول: فروشنده هم باید بتواند
    // دوباره وصل شود یا گفتگو را ببندد؛ وگرنه یک‌بار که چت فروشنده ثبت شد،
    // /link بعدی به‌عنوان پیام فروشنده تفسیر می‌شد.
    if (command?.[1] === 'start') return this.start(chatId, message, command[2]?.trim() ?? '');
    if (command?.[1] === 'link') return this.linkOwner(chatId, message, command[2]?.trim() ?? '');
    if (command?.[1] === 'stop') return this.stop(chatId);

    // اگر همین چتِ فروشنده است، پیامش یا پاسخ به مشتری است یا اعلان/دستور.
    const ownerOf = await this.ownerChannel(chatId, message);
    if (ownerOf === 'unresolved') {
      await this.send(chatId, 'گفتگو مشخص نیست. لطفاً از پنل همان فروشگاه پاسخ بدهید.');
      return { status: 'handled', replies: 1, kind: 'chat_not_found' };
    }
    if (ownerOf) return this.sellerMessage(ownerOf, chatId, text, message);

    const quote = message.reply_to_message;
    if (quote && quote.from?.is_bot !== false) {
      const conversation = await this.conversationFor(chatId);
      if (conversation) {
        const routed = await this.routeSellerReply(conversation, {
          id: String(quote.message_id), text: quote.text ?? quote.caption,
        }, text);
        if (routed) return routed;
      }
    }

    const document = message.document as { mime_type?: string; file_id?: string } | undefined;
    const photoId = largestPhotoId(message.photo)
      ?? (document?.mime_type?.startsWith('image/') ? document.file_id : undefined);
    if (photoId && (!forwarded || (await this.conversationFor(chatId))?.receiptOrderId) && (!message.chat.type || message.chat.type === 'private')) {
      const image = await this.client.downloadPhoto(photoId).catch(() => null);
      if (image) return this.handleMessengerPhoto(chatId, image);
      await this.handleMessengerPhotoError(chatId);
      return { status:'handled', replies:1, kind:'receipt_download_error' };
    }
    if (command?.[1] === 'help') return this.help(chatId);
    if (command?.[1] === 'orders') return this.myOrders(chatId);
    if (command?.[1] === 'products') return this.catalogMessage(chatId);
    if (text.startsWith('/')) return { status: 'ignored', reason: 'unknown_command' };

    // دکمه‌های کیبورد پایین چت: تلگرام فقط متن می‌فرستد، پس اینجا به عملیات
    // واقعی تبدیل می‌شوند (فهرست محصولات، راهنما، وصل‌شدن به فروشنده).
    const action = actionOf(text);
    if (action && (await this.conversationFor(chatId))?.receiptOrderId) return this.customerMessage(chatId,text,message);
    if (action === 'catalog') return this.catalogMessage(chatId);
    if (action === 'help') return this.help(chatId);

    if (!text) {
      if (!forwarded) return { status: 'ignored', reason: 'unsupported_type' };
      // پست فوروارد‌شده‌ی بدون متن: عکس/ویدیو است و ما فقط متن را می‌خوانیم.
      await this.send(chatId, [
        'این پست متنی ندارد که بتوانم محصولش را تشخیص بدهم.',
        'اسم یا کد محصول را بنویسید، یا متن پست را کپی و بفرستید.',
      ].join('\n'));
      return { status: 'handled', replies: 1, kind: 'forward_no_text' };
    }

    return this.customerMessage(chatId, text, message);
  }

  /**
   * منبع فوروارد، اگر پیام فوروارد شده باشد.
   * Bot API 7 `forward_origin` می‌فرستد و نسخه‌های قدیمی `forward_from*`؛ هر دو
   * بررسی می‌شوند تا با هر کلاینتی کار کند.
   */
  static forwardSource(message: IncomingMessage): string {
    const origin = message.forward_origin;
    if (origin) {
      return origin.chat?.title ?? origin.chat?.username ?? origin.sender_user?.first_name ?? origin.sender_user_name ?? origin.type;
    }
    return message.forward_from_chat?.title ?? message.forward_from_chat?.username ?? message.forward_from?.first_name ?? message.forward_sender_name ?? '';
  }

  // ---------------------------------------------------------------- /start CODE
  private async start(chatId: string, message: NonNullable<IncomingUpdate['message']>, payload: string): Promise<HandleResult> {
    // لینک فروشنده: start=own_<code>
    if (!chatId.includes(':') && payload.startsWith('own_')) return this.linkOwner(chatId, message, payload.slice(4));

    const platform = chatId.startsWith('bale:') ? 'BALE' : chatId.startsWith('rubika:') ? 'RUBIKA' : null;
    const channel = payload
      ? await this.db.channel.findFirst({ where: { code: payload, ...(platform ? {} : { active: true }), shop: { is: { active: true, ...(platform ? {channelConnections:{some:{platform,status:'CONNECTED' as const}}} : {}) } } }, include: { shop: { select: { id: true, name: true, handoffMessage: true } } } })
      : null;

    if (!channel) {
      await this.send(chatId, 'سلام! برای ارتباط با فروشگاه، لینک اختصاصی فروشگاه را باز کنید.');
      return { status: 'handled', replies: 1, kind: 'no_code' };
    }

    // اگر خود فروشنده با کد مشتری وارد شد، به او بگوییم و چت را به‌عنوان فروشنده ثبت نکنیم
    if (channel.ownerChat === chatId) {
      await this.send(chatId, 'شما فروشنده‌ی این فروشگاه هستید؛ اعلان‌ها به همین چت می‌آید.');
      return { status: 'handled', replies: 1, kind: 'owner_start' };
    }

    await this.db.telegramConversation.upsert({
      where: { shopId_chatId: { shopId: channel.shopId, chatId } },
      update: { lastSeenAt: new Date(), receiptOrderId:null, username: message.chat.username ?? '', firstName: message.chat.first_name ?? '' },
      create: { shopId: channel.shopId, chatId, username: message.chat.username ?? '', firstName: message.chat.first_name ?? '' },
    });

    // خوش‌آمد حرفه‌ای + کیبورد عملیات: مشتری از همان پیام اول می‌بیند بات چه
    // می‌تواند بکند و لازم نیست چیزی تایپ کند.
    const shop = await this.db.shop.findUniqueOrThrow({
      where: { id: channel.shopId },
      select: { name: true, shipping: true, payment: true, workingHours: true, returns: true },
    });
    const productCount = await this.db.product.count({ where: { shopId: channel.shopId, active: true } });
    const capabilities = [
      productCount > 0 ? `${productCount.toLocaleString('fa-IR')} محصول` : '',
      shop.shipping.trim() ? 'ارسال' : '',
      shop.payment.trim() ? 'پرداخت' : '',
      shop.workingHours.trim() ? 'ساعت کاری' : '',
    ].filter(Boolean);
    await this.sendWithButtons(chatId, welcomeText({ name: shop.name, capabilities }), homeButtons, 'HTML');
    this.botMenu();
    this.audit.record({ action: 'telegram.customer_start', entity: 'channel', entityId: channel.id, shopId: channel.shopId, meta: { chatId } });
    return { status: 'handled', replies: 1, kind: 'customer_start' };
  }

  // --------------------------------------------------------------- /start own_
  private async linkOwner(chatId: string, message: NonNullable<IncomingUpdate['message']>, code: string): Promise<HandleResult> {
    if (!code) {
      await this.send(chatId, 'کد اتصال را از پنل سلورا (تنظیمات → اتصال تلگرام) بگیرید و به شکل /link CODE بفرستید.');
      return { status: 'handled', replies: 1, kind: 'owner_code_missing' };
    }
    const channel = await this.db.channel.findFirst({ where: { ownerCode: code, shop: { is: { active: true } } }, include: { shop: { select: { id: true, name: true } } } });
    if (!channel) {
      await this.send(chatId, 'این کد معتبر یا منقضی شده است. از پنل یک کد تازه بگیرید.');
      return { status: 'handled', replies: 1, kind: 'owner_code_invalid' };
    }
    await this.db.channel.update({
      where: { id: channel.id },
      data: { ownerChat: chatId, ownerLinkedAt: new Date(), ownerCode: null },
    });
    // گفتگوی مشتری با همین چت را پاک کن تا اعلان‌های فروشنده با مکالمه‌ی مشتری قاطی نشود
    await this.db.telegramConversation.deleteMany({ where: { shopId: channel.shopId, chatId } });
    await this.send(chatId, `✅ این چت به «${channel.shop.name}» وصل شد.\nاز این پس اعلان فروش و موجودی کم را همین‌جا می‌گیرید.`);
    this.audit.record({ action: 'telegram.owner_linked', entity: 'channel', entityId: channel.id, shopId: channel.shopId, meta: { chatId, username: message.chat.username ?? '' } });
    return { status: 'handled', replies: 1, kind: 'owner_linked' };
  }

  private async stop(chatId: string): Promise<HandleResult> {
    const removed = await this.db.telegramConversation.deleteMany({ where: { chatId } });
    await this.send(chatId, removed.count > 0 ? 'گفتگو بسته شد. هر وقت خواستید دوباره از لینک فروشگاه وارد شوید.' : 'گفتگوی فعالی برای این چت نبود.');
    return { status: 'handled', replies: 1, kind: 'stop' };
  }

  private async help(chatId: string): Promise<HandleResult> {
    const conversation = await this.conversationFor(chatId);
    const shop = conversation
      ? await this.db.shop.findUnique({
        where: { id: conversation.shopId },
        select: { name: true, shipping: true, payment: true, workingHours: true, returns: true },
      })
      : null;
    const text = shop
      ? helpText(shop)
      : ['<b>راهنمای بات</b>', 'برای دیدن محصولات و قیمت‌ها، لینک اختصاصی فروشگاه را باز کنید.'].join('\n');
    await this.sendWithButtons(chatId, text, shop ? [homeBack] : undefined, 'HTML');
    return { status: 'handled', replies: 1, kind: 'help' };
  }

  /**
   * فهرست محصولات فعال فروشگاه با دکمه‌ی هر محصول.
   * `/products` و دکمه‌ی «محصولات و قیمت‌ها» به همین‌جا می‌رسند.
   */
  private async catalogMessage(chatId: string): Promise<HandleResult> {
    const conversation = await this.conversationFor(chatId);
    if (!conversation) {
      await this.send(chatId, 'برای دیدن محصولات، اول لینک اختصاصی فروشگاه را باز کنید.');
      return { status: 'handled', replies: 1, kind: 'no_conversation' };
    }
    const products = await this.catalog(conversation.shopId);
    if (products.length === 0) {
      await this.sendWithButtons(chatId, 'فهرست محصولات هنوز خالی است؛ فروشنده به‌زودی اضافه می‌کند.',[homeBack]);
      return { status: 'handled', replies: 1, kind: 'catalog_empty' };
    }
    const reply = clarifyProducts(products, 'محصولات فروشگاه', 0);
    await this.db.telegramConversation.update({where:{id:conversation.id},data:{clarify:{round:0,listQuery:'',page:0},draft:Prisma.DbNull}});
    await this.sendWithButtons(chatId, reply.text, [...(reply.buttons ?? []),homeBack], reply.parseMode);
    return { status: 'handled', replies: 1, kind: 'catalog' };
  }

  /**
   * ثبت فهرست فرمان‌ها و حالت منوی ☰ — یک‌بار برای هر توکن.
   *
   * عمداً fire-and-forget: اگر تلگرام در دسترس نباشد (یا توکن تازه باشد و هنوز
   * تأیید نشده باشد)، راه‌اندازی سرویس و پاسخ‌دهی بات نباید متوقف شود.
   */
  private menuToken = '';
  botMenu(): void {
    const token = (process.env.TELEGRAM_BOT_TOKEN ?? '').trim();
    if (!token || token === this.menuToken) return;
    this.menuToken = token;
    void (async () => {
      const config = readTelegramConfig();
      const client = new TelegramClient(config);
      const [commands, button] = await Promise.all([
        client.setMyCommands(BOT_COMMANDS),
        client.setChatMenuButton(),
      ]);
      if (!commands.ok) this.logger.warn(`ثبت فهرست فرمان‌های بات انجام نشد: ${commands.description ?? commands.error}`);
      if (!button.ok) this.logger.debug?.(`ثبت منوی چت انجام نشد: ${button.description ?? button.error}`);
    })().catch(() => undefined);
  }

  // ---------------------------------------------------------------- مشتری
  private async customerMessage(chatId: string, text: string, message?: IncomingMessage, sourceId?: string): Promise<HandleResult> {
    const conversation = await this.conversationFor(chatId);
    if (!conversation) {
      await this.send(chatId, 'برای شروع، لینک اختصاصی فروشگاه را باز کنید.');
      return { status: 'handled', replies: 1, kind: 'no_conversation' };
    }
    const access = await this.subscriptions.botAccess(conversation.shopId);
    if (!access.active) {
      await this.send(chatId, 'دورهٔ آزمایشی این فروشگاه به پایان رسیده و پاسخ‌گویی موقتاً متوقف است. اطلاعات شما حفظ شده است.');
      return { status: 'handled', replies: 1, kind: 'subscription_expired' };
    }

    // take-over: فروشنده گفتگو را در دست گرفته؛ بات خودکار جواب نمی‌دهد و
    // پیام فقط ثبت می‌شود تا فروشنده از پنل ببیند.
    if (conversation.humanTakeover && !conversation.receiptOrderId && !isTextReceipt(text)) {
      await this.db.chatMessage.create({
        data: { shopId: conversation.shopId, chatId, direction: 'in', author: 'customer', text },
      }).catch(() => undefined);
      this.realtime.emitShop(conversation.shopId, 'chat', { chatId, takeover: true });
      return { status: 'handled', replies: 0, kind: 'human_takeover' };
    }

    if (conversation.receiptOrderId || isTextReceipt(text)) {
      if (conversation.receiptOrderId && /^(لغو|انصراف|بازگشت)$/.test(text.trim())) {
        await this.db.telegramConversation.update({where:{id:conversation.id}, data:{receiptOrderId:null}});
        await this.send(chatId, 'از مرحلهٔ ارسال رسید خارج شدید. سفارش شما تغییری نکرد.');
        return { status:'handled', replies:1, kind:'receipt_cancelled' };
      }
      await this.send(chatId, photoPrompt + (conversation.receiptOrderId ? ' برای خروج «لغو» را بنویسید.' : ''));
      return { status:'handled', replies:1, kind:'receipt_photo_required' };
    }

    const draft = TelegramService.readDraft(conversation.draft);
    if (draft) {
      const escape = draft.step !== 'confirm' && /^(قیمت|موجودی|ارسال|ساعت)(?:\s|$)/u.test(text);
      if (escape) {
        await this.db.telegramConversation.update({ where: { id: conversation.id }, data: { draft: Prisma.DbNull } });
      } else {
        const id = sourceId ?? (message && (!message.chat.type || message.chat.type === 'private') ? String(message.message_id) : '');
        return this.withMenu(conversation, chatId, async () => {
          const result = await this.continueOrder(conversation, draft, { text });
          if (id && this.menuScope.getStore()?.committed) {
            await this.removeOrderInput(chatId,id).catch(() => undefined);
          }
          return result;
        });
      }
    }

    const [shop, products] = await Promise.all([
      this.db.shop.findUniqueOrThrow({
        where: { id: conversation.shopId },
        select: { id: true, shipping: true, payment: true, workingHours: true, returns: true, handoffMessage: true, name: true, tone: true },
      }),
      this.catalog(conversation.shopId),
    ]);
    const forwardSource = message ? TelegramService.forwardSource(message) : '';

    // نقل‌قول: مشتری روی یک پیام (معمولاً پیام بات/فروشنده) ریپلای زده است.
    const quoted = message?.reply_to_message
      ? {
        text: (message.reply_to_message.text ?? message.reply_to_message.caption ?? '').slice(0, 300),
        from: message.reply_to_message.from?.is_bot ? 'out' : 'in',
      }
      : null;

    // «تحویل گرفتم» پیش از هر قاعده‌ای بررسی می‌شود.
    // چرا اول: قاعده‌ی «ارسال و تحویل» به همین واژه می‌چسبد و قبلاً به مشتری
    // هزینه‌ی پست را توضیح می‌داد، در حالی که منظورش تأیید دریافت بود.
    if (isDeliveryConfirmation(text)) {
      const confirmed = await this.confirmDelivery(conversation, chatId, text, quoted);
      if (confirmed) return confirmed;
    }
    // چند پیام نامفهوم پشت‌سرهم؟ تا ۳ بار سؤال می‌پرسیم، بعد از آن ارجاع.
    const round = TelegramService.clarifyRound(conversation.clarify);
    const rule = composeReply(text, shop as BrainShop, products, { round });
    const reply = await shopReply({
      db:this.db, ai:this.ai, shopId:conversation.shopId, chatId, shop, products, text, rule,
      limitExceeded:async () => {
        const over = await this.subscriptions.aiLimitExceeded(conversation.shopId,access.plan);
        if (over) await this.notifyOwner(conversation.shopId, 'سقف پاسخ هوش مصنوعی پلن شما پر شده است.').catch(()=>false);
        return over;
      },
    });
    if (reply.source !== 'rules') {
      this.audit.record({ action:'telegram.ai_answer', entity:'conversation', entityId:conversation.id,
        shopId:conversation.shopId, meta:{ model:this.ai.model } });
    }

    if (process.env.DEBUG_CLARIFY) this.logger.debug(`clarify round=${round} kind=${reply.kind} reason=${reply.reason}`);

    // پاسخ روشن → شمارنده‌ی «نفهمیدم» صفر می‌شود؛ سؤال روشن‌کننده → یکی جلو.
    const unclear = reply.kind === 'clarify' && (reply.reason ?? '').startsWith('unclear');
    // پرسشِ فهرست صفحه‌بندی‌شده ذخیره می‌شود تا دکمه‌ی «بعدی» همان محصولات را
    // دوباره بسازد (و نه کاتالوگ کامل را).
    const clarifyState = unclear
      ? { round: round + 1, last: text.slice(0, 200) }
      : reply.listQuery
        ? { round: 0, listQuery: reply.listQuery }
        : null;
    await this.db.telegramConversation.update({
      where: { id: conversation.id },
      data: { lastReplySource:reply.kind==='handoff' ? 'handoff' : reply.source==='rules' ? 'fresh' : 'llm', clarify: clarifyState ?? Prisma.DbNull, messageCount: { increment: 1 }, lastSeenAt: new Date() },
    });

    let replies = 0;
    if (reply.kind === 'handoff' && /^(سفارش|خرید|میخوام بخرم|می‌خوام بخرم|سفارش بدم|می‌خوام سفارش بدم)$/u.test(text.trim()) && products.length > 0) {
      // «سفارش» بدون نام محصول: کاتالوگ را نشان می‌دهیم، حدس نمی‌زنیم.
      if (await this.sendWithButtons(chatId, 'کدام محصول را می‌خواهید؟', productButtons(products))) replies += 1;
      return { status: 'handled', replies, kind: 'catalog' };
    }

    // پیام مشتری برای تاریخچه‌ی گفتگو (پنل و /chat) ثبت می‌شود.
    const recorded = await this.logInbound(conversation.shopId, chatId, text, quoted);
    const lines = [recorded && reply.kind === 'handoff' ? handoffConfirmation : reply.text];
    if (!recorded && forwardSource && reply.kind === 'handoff') {
      lines.unshift(`این پست از «${forwardSource}» است، ولی محصولش را در کاتالوگ فروشگاه پیدا نکردم.`);
    }
    const outbound = lines.join('\n');
    const choices = reply.buttons?.length ? [...reply.buttons, homeBack]
      : reply.kind === 'handoff' ? undefined
      : reply.kind === 'clarify' ? [homeButtons[0],homeButtons[3]]
      : /ارسال|پرداخت|سفارش/.test(text) ? [homeButtons[3],homeBack]
      : [[{text:'محصولات فروشگاه',data:'menu:catalog'}, {text:'منوی اصلی',data:'menu:home'}]];
    if (await this.sendWithButtons(chatId, outbound, choices, reply.parseMode)) {
      replies += 1;
      // پاسخ بات هم در تاریخچه می‌نشیند؛ وگرنه پنل فقط نیمی از گفتگو را نشان
      // می‌داد و فروشنده نمی‌دانست بات چه گفته است (درخواست کاربر).
      await this.logOutbound(conversation.shopId, chatId, outbound, 'bot');
    }

    if (reply.kind === 'handoff') {
      const code = TelegramService.conversationCode(conversation.id);
      const transcript = await this.recentTranscript(conversation.shopId, chatId, 6);
      const notified = await this.notifyOwner(conversation.shopId, [
        `🔔 <b>سؤال نیازمند پاسخ انسانی</b> در «${escapeHtml(shop.name)}»`,
        `از: ${escapeHtml(conversation.firstName || 'مشتری')}${conversation.username ? ` (@${escapeHtml(conversation.username)})` : ''}`,
        ...(forwardSource ? [`فوروارد از: ${escapeHtml(forwardSource)}`] : []),
        '',
        escapeHtml(text),
        ...(transcript ? ['', '<b>چند پیام آخر:</b>', ...transcript.map(line => `<i>${escapeHtml(line)}</i>`)] : []),
        '',
        ...(reply.reason?.startsWith('unclear') || reply.reason?.startsWith('no_data')
          ? [`⚠️ بات بعد از ${MAX_CLARIFY_ROUNDS.toLocaleString('fa-IR')} بار پرسیدن، منظور مشتری را نفهمید.`]
          : []),
        `↩️ برای پاسخ، روی همین پیام «پاسخ» بزنید.`,
        `#گفتگو ${code}`,
      ].join('\n'), true);
      if (notified) replies += 1;
    }

    this.audit.record({
      action: 'telegram.message',
      entity: 'conversation',
      entityId: conversation.id,
      shopId: conversation.shopId,
      meta: { kind: reply.kind, reason: reply.reason ?? null, chars: text.length, forwarded: Boolean(forwardSource), handoffNotified: reply.kind === 'handoff' },
    });
    return { status: 'handled', replies, kind: reply.kind };
  }

  /** تعداد سؤال‌های روشن‌کننده‌ای که تا حالا پرسیده‌ایم. */
  static clarifyRound(value: unknown): number {
    if (!value || typeof value !== 'object') return 0;
    const round = (value as { round?: unknown }).round;
    return typeof round === 'number' && round > 0 && round < 50 ? round : 0;
  }

  /** چند پیام آخر گفتگو، برای اینکه فروشنده بفهمد مشتری چه گفته بود. */
  private async recentTranscript(shopId: string, chatId: string, take = 6): Promise<string[]> {
    try {
      const rows = await this.db.chatMessage.findMany({
        where: { shopId, chatId },
        orderBy: { createdAt: 'desc' },
        take,
        select: { direction: true, text: true },
      });
      return rows.reverse().map(item => `${item.direction === 'in' ? 'مشتری' : 'فروشنده'}: ${item.text.slice(0, 120)}`);
    } catch {
      return [];
    }
  }

  /** ثبت پیام عادی و نقل‌قول در پنل. پاسخ مستقیم به فروشنده جداگانه ثبت می‌شود. */
  private async logInbound(shopId: string, chatId: string, text: string, reply?: { text: string; from: string } | null): Promise<boolean> {
    try {
      const saved = await this.db.chatMessage.create({
        data: {
          shopId, chatId, direction: 'in', author: 'customer', text: text.slice(0, 4000),
          replyText: (reply?.text ?? '').slice(0, 300),
          replyFrom: (reply?.from ?? '').slice(0, 8),
        },
        select: { id: true },
      });
      this.realtime.emitShop(shopId, 'chat', { chatId, messageId: saved.id, author: 'customer' });
      this.realtime.emitAdmin('chat', { shopId, chatId });
      return true;
    } catch (error) {
      this.logger.warn('ثبت پیام مشتری ناموفق بود');
      return false;
    }
  }

  /**
   * پاک‌کردن تگ‌های HTML تلگرام برای نمایش در پنل.
   *
   * پیام‌ها با `<b>`/`<i>`/`<code>` به تلگرام می‌روند؛ پنل متن ساده نشان می‌دهد،
   * پس اگر همان رشتهٔ خام ذخیره شود، کاربر تگ‌ها را عیناً می‌بیند (باگ
   * گزارش‌شده: «<b>سفارش … تحویل شد.</b>»). اینجا هم تگ حذف می‌شود و هم موجودیت‌های
   * HTML رمزگشایی می‌شوند تا متن گفتگو همان چیزی باشد که مشتری دیده است.
   */
  private static plainForPanel(text: string): string {
    return text
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div)>/gi, '\n')
      .replace(/<[^>]*>/g, '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  /** ثبت پاسخ فروشگاه (بات یا فروشنده) در تاریخچهٔ گفتگو + رخداد زنده. */
  private async logOutbound(shopId: string, chatId: string, text: string, author: 'bot' | 'seller'): Promise<void> {
    try {
      const saved = await this.db.chatMessage.create({
        data: { shopId, chatId, direction: 'out', author, text: TelegramService.plainForPanel(text).slice(0, 4000) },
        select: { id: true },
      });
      this.realtime.emitShop(shopId, 'chat', { chatId, messageId: saved.id, author });
      this.realtime.emitAdmin('chat', { shopId, chatId });
    } catch (error) {
      this.logger.warn(`ثبت پاسخ فروشگاه ناموفق: ${error instanceof Error ? error.message : 'unknown'}`);
    }
  }

  /**
   * تأیید تحویل توسط مشتری.
   *
   * سفارش «ارسال‌شده» همان چت به «تحویل‌شده» می‌رود، به فروشنده اعلان می‌رسد و
   * مشتری یک پیام تشکر می‌گیرد. اگر سفارشی در وضعیت ارسال‌شده نباشد، `null`
   * برمی‌گردد تا مسیر پاسخ عادی ادامه پیدا کند (بات بی‌دلیل «تحویل شد» نمی‌گوید).
   */
  private async confirmDelivery(
    conversation: { id: string; shopId: string; firstName: string },
    chatId: string,
    text: string,
    quoted: { text: string; from: string } | null,
  ): Promise<HandleResult | null> {
    const order = await this.orders.confirmDeliveryByCustomer(conversation.shopId, chatId);
    if (!order) return null;

    await this.logInbound(conversation.shopId, chatId, text, quoted);
    const message = [
      `✅ <b>سفارش ${escapeHtml(order.code)} تحویل شد.</b>`,
      orderItems(order.items, escapeHtml),
      'ممنون که تحویلش را تأیید کردید 🌿',
      'اگر دوست داشتید، نظرتان درباره‌ی خرید را همین‌جا بنویسید تا بقیه هم ببینند.',
    ].join('\n');
    const sent = await this.send(chatId, message, undefined, 'HTML');
    // فقط پیام واقعاً ارسال‌شده در تاریخچه ثبت می‌شود؛ همان قاعده‌ای که در پاسخ
    // فروشنده هم رعایت شده تا پنل هیچ‌وقت پیامی را که مشتری ندیده نشان ندهد.
    if (sent) await this.logOutbound(conversation.shopId, chatId, message, 'bot');
    this.audit.record({
      action: 'telegram.delivery_confirmed', entity: 'order', entityId: order.id,
      shopId: conversation.shopId, meta: { code: order.code, chatId },
    });
    return { status: 'handled', replies: sent ? 1 : 0, kind: 'delivery_confirmed' };
  }

  /** کاتالوگ فعال فروشگاه؛ سقف ۵۰۰ محصول مثل مسیر داشبورد. */
  private async catalog(shopId: string): Promise<CatalogProduct[]> {
    const products = await this.db.product.findMany({
      where: { shopId, active: true },
      take: 501,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        title: true,
        variants: { where: { active: true }, take: 12, select: { id: true, size: true, color: true, optionsJson: true, price: true, stock: true } },
      },
    });
    return products.length > 500 ? products.slice(0, 500) : products;
  }

  private async handleCallback(callback: IncomingCallback): Promise<HandleResult> {
    const chatId = String(callback.message?.chat.id ?? callback.from.id);
    let data = callback.data ?? '';
    // بدون این، چرخ‌لودینگ دکمه در گوشی مشتری گیر می‌کند.
    if (!chatId.startsWith('bale:') && !chatId.startsWith('rubika:')) {
      await this.client.answerCallbackQuery(callback.id).catch(() => undefined);
    }

    const conversation = await this.conversationFor(chatId);
    if (!conversation) {
      await this.send(chatId, 'برای شروع، لینک اختصاصی فروشگاه را باز کنید.');
      return { status: 'handled', replies: 1, kind: 'no_conversation' };
    }
    if (conversation.humanTakeover || !(await this.subscriptions.botAccess(conversation.shopId)).active) return {status:'ignored',reason:'automation_unavailable'};
    const state = menuState(conversation.interactiveState);
    const encoded = /^i:([a-f0-9]{12}):(\d+)$/.exec(data);
    if (encoded) {
      if (!state || state.nonce !== encoded[1] || !state.actions[Number(encoded[2])]) return {status:'ignored',reason:'stale_menu'};
      data = state.actions[Number(encoded[2])];
    } else if (state && !data.startsWith('watch:')) {
      // Legacy menus cannot change a newly versioned order. Restock notices are independent.
      return {status:'ignored',reason:'stale_menu'};
    }
    if (!encoded && data.startsWith('pay:')) return {status:'ignored', reason:'stale_menu'};
    const sourceId = String(callback.message?.message_id ?? '');
    if (encoded && state?.messageId && sourceId && !chatId.startsWith('rubika:') && sourceId !== state.messageId) return {status:'ignored',reason:'wrong_menu'};
    // Legacy standalone restock notices must not replace another menu.
    const anchor = encoded ? (state?.messageId || (!chatId.startsWith('rubika:') ? sourceId : '')) : (chatId.startsWith('rubika:') ? '' : sourceId);
    return this.withMenu(conversation, chatId, () => this.dispatchCallback(conversation,chatId,data), anchor);
  }

  private async withMenu(conversation: {id:string;interactiveState:Prisma.JsonValue}, chatId:string, run:()=>Promise<HandleResult>, anchor?:string):Promise<HandleResult> {
    const raw = conversation.interactiveState;
    const state = menuState(raw);
    if (state?.busyUntil && state.busyUntil > Date.now()) return {status:'ignored',reason:'menu_busy'};
    const locked:MenuState = {...(state ?? {messageId:'',nonce:'',actions:[]}),busyUntil:Date.now()+60000};
    const lock = await this.db.telegramConversation.updateMany({where:{id:conversation.id,interactiveState:{equals:raw === null ? Prisma.DbNull : raw as Prisma.InputJsonValue}},data:{interactiveState:locked,lastSeenAt:new Date()}});
    if (!lock.count) return {status:'ignored',reason:'menu_changed'};
    const scope: MenuScope = {chatId,conversationId:conversation.id,anchor:anchor ?? state?.messageId ?? ''};
    try { return await this.menuScope.run(scope,run); }
    finally { if (!scope.committed) await this.db.telegramConversation.updateMany({where:{id:conversation.id,interactiveState:{equals:locked}},data:{interactiveState:state ? {...state,busyUntil:0} : Prisma.DbNull}}); }
  }

  async paymentAction(
    conversation: { id:string; shopId:string; chatId:string },
    data: string,
    reply: (value:string) => Promise<boolean>,
  ): Promise<HandleResult> {
    const { chatId } = conversation;
    const [, action, orderId, methodId, version] = data.split(':');
    const order = await this.db.order.findFirst({
      where: { id: orderId, shopId: conversation.shopId, chatId, status:'AWAITING_PAYMENT' },
      select: { id:true, code:true, total:true, items: itemSummarySelect },
    });
    if (!order) {
      await reply('این سفارش در انتظار پرداخت نیست. وضعیت سفارش‌ها را بررسی کنید.');
      return { status:'handled', replies:1, kind:'receipt_unavailable' };
    }
    // A separate message keeps the original invoice and its buttons usable.
    let value = '';
    if (action === 'receipt') {
      await this.db.telegramConversation.update({where:{id:conversation.id},data:{receiptOrderId:order.id}});
      value = 'سفارش ' + order.code + '\n' + orderItems(order.items) + '\n' + photoPrompt + ' برای خروج «لغو» را بنویسید.';
    } else if (action === 'amount') {
      value = String(order.total);
    } else if (action === 'card') {
      const cards = await this.paymentMethods.activeForCustomer(conversation.shopId);
      value = cards.find(card => card.id === methodId && card.version === Number(version))?.cardNumber ?? 'اطلاعات این کارت تغییر کرده است. از فروشنده راهنمایی بگیرید.';
    }
    const sent = value && await reply(value);
    return { status:'handled', replies:sent ? 1 : 0, kind:'pay_' + action };
  }

  private async dispatchCallback(conversation: import('@prisma/client').TelegramConversation, chatId:string, data:string):Promise<HandleResult> {
    if (data.startsWith('pay:')) {
      return this.paymentAction(conversation, data, text => this.menuScope.exit(() => this.send(chatId, text)));
    }
    if(data==='menu:home'){
      const shop=await this.db.shop.findUniqueOrThrow({where:{id:conversation.shopId},select:{name:true}});
      await this.db.telegramConversation.update({where:{id:conversation.id},data:{draft:Prisma.DbNull,receiptOrderId:null}});
      const ok=await this.sendWithButtons(chatId,welcomeText({name:shop.name,capabilities:[]}),homeButtons,'HTML');
      return {status:'handled',replies:ok?1:0,kind:'menu'};
    }
    if(data==='menu:catalog')return this.catalogMessage(chatId);
    if(data==='menu:help')return this.help(chatId);
    if(data==='menu:orders')return this.myOrders(chatId);
    if(data==='menu:human'){
      const cleared = await this.db.telegramConversation.update({
        where:{id:conversation.id},data:{draft:Prisma.DbNull,receiptOrderId:null},
      });
      return routedConversation.run(cleared,()=>this.customerMessage(chatId,'صحبت با فروشنده'));
    }
    if(data==='cart:view'||data.startsWith('cart:more:')||data.startsWith('cart:less:')){
      if(data!=='cart:view'){
        const [,op,id]=data.split(':');
        const items=await this.cart.get(conversation.shopId,chatId);
        const item=items.find(i=>i.variantId===id);
        const variant=await this.db.variant.findFirst({where:{id,shopId:conversation.shopId,active:true,product:{active:true}},select:{stock:true}});
        if(item&&(op==='less'||(variant&&item.quantity<Math.min(variant.stock,99)))) await this.cart.setQuantity(conversation.shopId,chatId,id,item.quantity+(op==='more'?1:-1));
      }
      return this.showCart(conversation);
    }

    // «اگر موجود شد خبرم کن»
    if (data.startsWith('watch:')) {
      const productId = data.slice(6);
      const product = await this.db.product.findFirst({
        where: { shopId: conversation.shopId, id: productId, active: true },
        select: { id: true, title: true, variants: { where: { active: true }, select: { stock: true, price: true } } },
      });
      if (!product) {
        await this.send(chatId, 'این محصول دیگر در کاتالوگ نیست.');
        return { status: 'handled', replies: 1, kind: 'watch_gone' };
      }
      const totalStock = product.variants.reduce((sum, variant) => sum + Math.max(variant.stock, 0), 0);
      if (totalStock > 0) {
        // بین کلیک و این لحظه موجود شده؛ همان‌جا خبر می‌دهیم.
        const reply = describeProduct(product as never, 'قیمت');
        const replies = (await this.sendWithButtons(chatId, reply.text, reply.buttons, reply.parseMode)) ? 1 : 0;
        return { status: 'handled', replies, kind: 'watch_already_in_stock' };
      }
      await this.db.stockAlert.upsert({
        where: { shopId_chatId_productId: { shopId: conversation.shopId, chatId, productId } },
        create: { shopId: conversation.shopId, productId, chatId, firstName: conversation.firstName },
        update: { notifiedAt: null },
      });
      this.audit.record({
        action: 'telegram.stock_watch', entity: 'product', entityId: productId,
        shopId: conversation.shopId, meta: { chatId, title: product.title },
      });
      const replies = (await this.send(chatId, `🔔 ثبت شد. به‌محض شارژ شدن «${product.title}» همین‌جا خبرتان می‌کنم.`)) ? 1 : 0;
      return { status: 'handled', replies, kind: 'stock_watch' };
    }

    // صفحه‌بندی فهرست محصولات: دکمه‌ی «بعدی»/«قبلی».
    // فهرست از روی همان پرسشی بازسازی می‌شود که صفحه‌ی قبلی را ساخته بود.
    if (data.startsWith('pg:')) {
      const page = Math.max(0, Number.parseInt(data.slice(3), 10) || 0);
      const state = (conversation.clarify ?? {}) as { listQuery?: string };
      const query = (state.listQuery ?? '').trim();
      const products = await this.catalog(conversation.shopId);
      const discovery = query ? discover(query, products) : ({ kind: 'none' } as const);
      const list = discovery.kind === 'many'
        ? discovery.products
        : discovery.kind === 'single'
          ? [discovery.product]
          : products;
      const reply = clarifyProducts(list, query || 'کاتالوگ فروشگاه', page);
      await this.db.telegramConversation.update({where:{id:conversation.id},data:{clarify:{round:0,listQuery:query,page},draft:Prisma.DbNull}});
      const replies = (await this.sendWithButtons(chatId, reply.text, [...(reply.buttons??[]),homeBack], reply.parseMode)) ? 1 : 0;
      this.audit.record({ action: 'telegram.list_page', entity: 'conversation', entityId: conversation.id, shopId: conversation.shopId, meta: { page, query } });
      return { status: 'handled', replies, kind: 'list_page' };
    }

    // دکمه‌های «منظورتان کدام است؟»
    if (data.startsWith('cl:')) {
      const intent = data.slice(3) as IntentId;
      const [shop,products] = await Promise.all([
        this.db.shop.findUniqueOrThrow({
          where: { id: conversation.shopId },
          select: { id: true, shipping: true, payment: true, workingHours: true, returns: true, handoffMessage: true, name: true, tone: true },
        }),
        this.catalog(conversation.shopId),
      ]);
      const answer = answerIntent(intent, shop as BrainShop, products);
      await this.db.telegramConversation.update({ where: { id: conversation.id }, data: { clarify: Prisma.DbNull } });
      if (!answer) {
        await this.sendWithButtons(chatId, 'فروشنده هنوز اطلاعات این بخش را ثبت نکرده است. اگر مایلید، از گزینهٔ زیر با فروشنده صحبت کنید.',[[{text:'صحبت با فروشنده',data:'menu:human'}],homeBack]);
        return { status: 'handled', replies: 1, kind: 'clarify_empty' };
      }
      const replies = (await this.sendWithButtons(chatId, answer.text, [...(answer.buttons??[]),homeBack], answer.parseMode)) ? 1 : 0;
      this.audit.record({ action: 'telegram.clarify_pick', entity: 'conversation', entityId: conversation.id, shopId: conversation.shopId, meta: { intent } });
      return { status: 'handled', replies, kind: 'clarify_pick' };
    }

    // انتخاب محصول از لیست رفع ابهام
    if (data.startsWith('p:')) {
      const productId = data.slice(2);
      const product = (await this.catalog(conversation.shopId)).find(item => item.id === productId);
      if (!product) {
        await this.send(chatId, 'این محصول دیگر موجود نیست. کاتالوگ را دوباره ببینید: /help');
        return { status: 'handled', replies: 1, kind: 'product_gone' };
      }
      const reply = describeProduct(product, 'قیمت');
      await this.db.telegramConversation.update({where:{id:conversation.id},data:{draft:Prisma.DbNull}});
      const page = (conversation.clarify as {page?:number}|null)?.page ?? 0;
      const replies = (await this.sendWithButtons(chatId, reply.text, [...(reply.buttons??[]),[{text:'◀ بازگشت به محصولات',data:'pg:'+page}],homeBack], reply.parseMode)) ? 1 : 0;
      this.audit.record({ action: 'telegram.product_pick', entity: 'conversation', entityId: conversation.id, shopId: conversation.shopId, meta: { productId, title: product.title } });
      return { status: 'handled', replies, kind: 'product_pick' };
    }

    // شروع سفارش برای یک سایز/رنگ مشخص
    if (data.startsWith('ord:')) {
      const variantId = data.slice(4);
      const variant = await this.db.variant.findFirst({
        where: { id: variantId, shopId: conversation.shopId, active: true },
        select: { id: true, size: true, color: true, optionsJson: true, price: true, stock: true, product: { select: { id: true, title: true, active: true } } },
      });
      if (!variant || !variant.product.active) {
        await this.send(chatId, 'این محصول دیگر در دسترس نیست.');
        return { status: 'handled', replies: 1, kind: 'variant_gone' };
      }
      if (variant.stock <= 0) {
        await this.send(chatId, `${variant.product.title} موجود نیست. اگر بخواهید به فروشنده اطلاع می‌دهم.`);
        await this.notifyOwner(conversation.shopId, `🔔 درخواست محصول ناموجود: ${variant.product.title}`);
        return { status: 'handled', replies: 1, kind: 'out_of_stock' };
      }
      const spec = variantSpec(variant);
      // تعداد را قبل از افزودن به سبد می‌پرسیم؛ وگرنه انتخاب تعداد در فلو سفارش
      // با مقدار پیش‌فرض یک در سبد نادیده گرفته می‌شد.
      const draft = startDraft({
        productId: variant.product.id,
        variantId: variant.id,
        title: variant.product.title,
        spec,
        price: variant.price,
        stock: variant.stock,
      });
      await this.saveDraft(conversation.id, draft);
      const prompt = promptFor(draft, conversation.firstName);
      const replies = (await this.sendWithButtons(chatId, prompt.text, prompt.buttons, prompt.parseMode)) ? 1 : 0;
      this.audit.record({ action: 'telegram.order_started', entity: 'conversation', entityId: conversation.id, shopId: conversation.shopId, meta: { variantId, title: variant.product.title } });
      return { status: 'handled', replies, kind: 'order_started' };
    }

    // سبد: افزودن محصول جدید (بازگشت به انتخاب، سبد حفظ می‌شود)
    if (data === 'cart:add') {
      return this.catalogMessage(chatId);
    }

    // سبد: شروع ثبت سفارش از همه‌ی اقلامی که مشتری انتخاب و تعدادشان را تأیید کرده.
    if (data === 'cart:checkout' || data.startsWith('cart:checkout:')) {
      const items = await this.cart.get(conversation.shopId, chatId);
      if (!items.length) {
        await this.send(chatId, 'سبد خرید خالی است. ابتدا محصولی انتخاب کنید.');
        return { status: 'handled', replies: 1, kind: 'empty_cart' };
      }
      const first = await this.db.variant.findFirst({
        where: { id: items[0].variantId, shopId: conversation.shopId, active: true },
        select: { id: true, size: true, color: true, optionsJson: true, price: true, stock: true, product: { select: { id: true, title: true, active: true } } },
      });
      if (!first || !first.product.active) {
        await this.cart.remove(conversation.shopId, chatId, items[0].variantId);
        await this.send(chatId, 'یکی از محصولات سبد دیگر در دسترس نیست؛ آن را حذف کردم. دوباره سفارش را نهایی کنید.');
        return { status: 'handled', replies: 1, kind: 'cart_item_gone' };
      }
      const variants = await this.db.variant.findMany({
        where: { shopId: conversation.shopId, id: { in: items.map(item => item.variantId) }, active: true, product: { active: true } },
        select: { id: true, size: true, color: true, optionsJson: true, price: true, product: { select: { title: true } } },
      });
      const summaries = items.flatMap(item => {
        const variant = variants.find(candidate => candidate.id === item.variantId);
        if (!variant) return [];
        const itemSpec = variantSpec(variant);
        return [{ title: variant.product.title, spec: itemSpec, price: variant.price, quantity: item.quantity }];
      });
      const spec = variantSpec(first);
      const draft = {
        ...startDraft({ productId: first.product.id, variantId: first.id, title: first.product.title, spec, price: first.price, stock: first.stock }),
        quantity: items[0].quantity,
        items: summaries,
        step: 'name' as const,
      };
      await this.saveDraft(conversation.id, draft);
      const prompt = promptFor(draft, conversation.firstName);
      const replies = (await this.sendWithButtons(chatId, prompt.text, prompt.buttons, prompt.parseMode)) ? 1 : 0;
      return { status: 'handled', replies, kind: 'checkout_started' };
    }

    // مراحل سفارش
    if (data.startsWith('flow:')) {
      const draft = TelegramService.readDraft(conversation.draft);
      if (!draft) {
        await this.send(chatId, 'سفارش فعالی نیست. از دکمه‌های محصول شروع کنید.');
        return { status: 'handled', replies: 1, kind: 'no_draft' };
      }
      if(data==='flow:back' && draft.step==='name' && draft.items?.length){
        await this.db.telegramConversation.update({where:{id:conversation.id},data:{draft:Prisma.DbNull}});
        return this.showCart(conversation);
      }
      return this.continueOrder(conversation, draft, { data });
    }

    const action = actionOf(data);
    if (action === 'catalog' || action === 'order') return this.catalogMessage(chatId);
    if (action === 'help') return this.help(chatId);
    return { status: 'ignored', reason: 'unknown_callback' };
  }

  // ------------------------------------------------------------- سفارش در بات
  static readDraft(raw: unknown): OrderDraft | null {
    if (!raw || typeof raw !== 'object') return null;
    const draft = raw as OrderDraft;
    return typeof draft.step === 'string' && typeof draft.variantId === 'string' ? draft : null;
  }

  private async saveDraft(conversationId: string, draft: OrderDraft) {
    await this.db.telegramConversation.update({
      where: { id: conversationId },
      data: { draft: draft as unknown as Prisma.InputJsonValue },
    });
  }

  private async showCart(conversation:{shopId:string;chatId:string}, notice=''):Promise<HandleResult>{
    const items=await this.cart.get(conversation.shopId,conversation.chatId);
    const variants=await this.db.variant.findMany({where:{shopId:conversation.shopId,id:{in:items.map(i=>i.variantId)}},select:{id:true,color:true,size:true,price:true,stock:true,active:true,product:{select:{title:true,active:true}}}});
    const lines=[notice,'🛒 <b>سبد خرید شما</b>'].filter(Boolean);
    const buttons:BotButton[][]=[];
    let total=0;
    const byId = new Map(variants.map(row => [row.id, row]));
    for(const item of items){
      const v=byId.get(item.variantId);
      const number=(buttons.length+1).toLocaleString("fa-IR");
      if(!v||!v.active||!v.product.active){await this.cart.remove(conversation.shopId,conversation.chatId,item.variantId);continue;}
      total+=v.price*item.quantity;
      lines.push(`${number}. ${escapeHtml(v.product.title)} ${escapeHtml([v.color,v.size].filter(Boolean).join('، '))} × ${item.quantity.toLocaleString('fa-IR')} — ${(v.price*item.quantity).toLocaleString('fa-IR')} تومان`);
      buttons.push([{text:item.quantity===1?`حذف مورد ${number}`:`➖ مورد ${number}`,data:'cart:less:'+v.id},...(item.quantity<Math.min(v.stock,99)?[{text:`➕ مورد ${number}`,data:'cart:more:'+v.id}]:[])]);
    }
    if(buttons.length){lines.push(`جمع کالاها: <b>${total.toLocaleString('fa-IR')} تومان</b>`);buttons.push([{text:'✅ نهایی‌کردن سفارش',data:'cart:checkout'}]);}
    else lines.push('سبد شما فعلاً خالی است.');
    buttons.push([{text:'➕ انتخاب محصول',data:'cart:add'}],homeBack);
    const ok=await this.sendWithButtons(conversation.chatId,lines.join('\n'),buttons,'HTML');
    return {status:'handled',replies:ok?1:0,kind:'cart'};
  }

  /** یک گام جلو رفتن در سفارش؛ حالت در draft می‌ماند تا ری‌استارت سرور گمش نکند. */
  private async continueOrder(
    conversation: { id: string; shopId: string; chatId: string; firstName: string },
    draft: OrderDraft,
    input: { text?: string; data?: string; telegramName?: string },
  ): Promise<HandleResult> {
    if (draft.step==='name' && draft.items?.length && (input.data==='flow:back'||/^(بازگشت|برگرد|قبلی)$/u.test(input.text?.trim()??''))){
      await this.db.telegramConversation.update({where:{id:conversation.id},data:{draft:Prisma.DbNull}});
      return this.showCart(conversation);
    }
    if (draft.step === 'confirm' && input.text) {
      const text = input.text.trim();
      const code = /^(?:کد(?: تخفیف)?|coupon)\s+([^\s]+)$/iu.exec(text);
      if (code || text === 'حذف کد') {
        let notice = '';
        try {
          if (code) {
            const cart = await this.cart.get(conversation.shopId, conversation.chatId);
            const items = cart.length ? cart : [{variantId:draft.variantId,quantity:draft.quantity??1}];
            const preview = await this.orders.previewDiscount(conversation.shopId,conversation.chatId,code[1],items);
            draft.discountCode=preview.code;
            draft.couponDiscount=preview.discount;
            const methods=await this.db.shippingMethod.findMany({where:{shopId:conversation.shopId,active:true},orderBy:[{sortOrder:'asc'},{createdAt:'asc'}]});
            const method=pickDefaultMethod(methods);
            draft.shippingCost=method?shippingCostFor(method,{subtotal:preview.subtotal,province:draft.province??'',city:draft.city??''}):0;
            draft.total=preview.subtotal+draft.shippingCost;
            notice='کد تخفیف اعمال شد.\n';
          } else {
            delete draft.discountCode; delete draft.couponDiscount;
            notice='کد تخفیف حذف شد.\n';
          }
          await this.saveDraft(conversation.id,draft);
        } catch(e) { notice=(e instanceof DiscountError?e.message:'بررسی کد انجام نشد؛ دوباره تلاش کنید.')+'\n'; }
        const prompt=promptFor(draft);
        const message=notice+prompt.text;
        const sent=await this.sendWithButtons(conversation.chatId, message, prompt.buttons, prompt.parseMode);
        return {status:'handled',replies:sent?1:0,kind:'order_discount'};
      }
    }
    const outcome = applyInput(draft, input);

    // انتخاب تعداد، پایان مرحله‌ی انتخاب محصول است: قلم دقیقاً با همان تعداد
    // به سبد می‌رود و مشتری بین افزودن محصول دیگر یا نهایی‌کردن انتخاب می‌کند.
    if (draft.step === 'quantity' && outcome.kind === 'prompt' && outcome.draft.step === 'name') {
      const currentItems = await this.cart.get(conversation.shopId,conversation.chatId);
      const existing = currentItems.find(item=>item.variantId===draft.variantId)?.quantity??0;
      const latest=await this.db.variant.findFirst({where:{id:draft.variantId,shopId:conversation.shopId,active:true,product:{active:true}},select:{stock:true}});
      if(!latest||existing+(outcome.draft.quantity??1)>latest.stock){
        await this.db.telegramConversation.update({where:{id:conversation.id},data:{draft:Prisma.DbNull}});
        return this.showCart(conversation,'موجودی برای این تعداد کافی نیست. تعداد سبد را بررسی کنید.');
      }
      await this.cart.add(conversation.shopId, conversation.chatId, draft.variantId, outcome.draft.quantity ?? 1);
      await this.db.telegramConversation.update({ where: { id: conversation.id }, data: { draft: Prisma.DbNull } });
      return this.showCart(conversation,'محصول به سبد اضافه شد.');
    }

    if (outcome.kind === 'cancel') {
      await this.db.telegramConversation.update({ where: { id: conversation.id }, data: { draft: Prisma.DbNull } });
      await this.sendWithButtons(conversation.chatId, outcome.reply.text, [homeBack]);
      this.audit.record({ action: 'telegram.order_cancelled', entity: 'conversation', entityId: conversation.id, shopId: conversation.shopId, meta: { title: draft.title } });
      return { status: 'handled', replies: 1, kind: 'order_cancelled' };
    }

    if (outcome.kind === 'ready') return this.finishOrder(conversation, outcome.draft);
    if (draft.step==='confirm' && outcome.draft.step!=='confirm') { delete outcome.draft.discountCode; delete outcome.draft.couponDiscount; }

    if (outcome.kind === 'prompt' && outcome.draft.step === 'confirm' && outcome.draft.items?.length) {
      const subtotal = outcome.draft.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
      const methods = await this.db.shippingMethod.findMany({ where: { shopId: conversation.shopId, active: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
      const method = pickDefaultMethod(methods);
      const shippingCost = method ? shippingCostFor(method, {
        subtotal,
        province: outcome.draft.province ?? '',
        city: outcome.draft.city ?? '',
      }) : 0;
      outcome.draft.shippingCost = shippingCost;
      outcome.draft.total = subtotal + shippingCost;
      outcome.reply = promptFor(outcome.draft, input.telegramName);
    }

    await this.saveDraft(conversation.id, outcome.draft);
    const sent = await this.sendWithButtons(conversation.chatId, outcome.reply.text, outcome.reply.buttons, outcome.reply.parseMode);
    return { status: 'handled', replies: sent ? 1 : 0, kind: outcome.kind === 'invalid' ? 'order_invalid' : 'order_step' };
  }

  /** ساخت سفارش و نمایش کارت‌ها پس از رزرو موجودی. */
  private async finishOrder(
    conversation: { id: string; shopId: string; chatId: string },
    draft: OrderDraft,
  ): Promise<HandleResult> {
    try {
      const cartItems = await this.cart.get(conversation.shopId, conversation.chatId);
      const items = cartItems.length > 0
        ? cartItems
        : [{ variantId: draft.variantId, quantity: draft.quantity ?? 1 }];
      await this.cart.validate(conversation.shopId, items);
      const order = await this.orders.create(conversation.shopId, {
        chatId: conversation.chatId,
        customerName: draft.name ?? '',
        customerPhone: draft.phone ?? '',
        address: fullAddress(draft),
        province: draft.province ?? '',
        city: draft.city ?? '',
        street: draft.street ?? '',
        alley: draft.alley ?? '',
        plaque: draft.plaque ?? '',
        unit: draft.unit ?? '',
        postalCode: draft.postalCode ?? '',
        items,
        discountCode: draft.discountCode,
        expectedCouponDiscount: draft.couponDiscount,
      });
      await this.cart.clear(conversation.shopId, conversation.chatId);
      await this.db.telegramConversation.update({ where: { id: conversation.id }, data: { draft: Prisma.DbNull, receiptOrderId: null } });

      const methods = await this.paymentMethods.activeForCustomer(conversation.shopId).catch(() => {
        this.logger.warn('Payment methods unavailable after order creation');
        return [];
      });
      const cardLines = methods.length > 0
        ? methods.map(method => [
            `💳 شماره کارت: <code>${escapeHtml(method.cardNumber.replace(/(\d{4})(?=\d)/g, '$1 '))}</code>`,
            `👤 به نام: ${escapeHtml(method.holderName)}`,
            method.bankName ? `🏦 ${escapeHtml(method.bankName)}` : '',
            method.instruction ? `📝 ${escapeHtml(method.instruction)}` : '',
          ].filter(Boolean).join('\n')).join('\n\n')
        : 'شماره کارت فروشگاه هنوز ثبت نشده است؛ فروشنده به‌زودی اطلاعات پرداخت را می‌فرستد.';

      const sent = await this.sendWithButtons(
        conversation.chatId,
        [
          '✅ <b>سفارش شما ساخته شد</b>',
          'وضعیت: در انتظار پرداخت',
          '',
          `🆔 کد سفارش: <code>${order.code}</code>`,
          ...order.items.map(item => `🛍 ${escapeHtml(item.title)}${item.spec ? ` (${escapeHtml(item.spec)})` : ''} × ${item.quantity.toLocaleString('fa-IR')} · ${item.price.toLocaleString('fa-IR')} تومان`),
          `🔢 مجموع تعداد: ${order.items.reduce((sum, item) => sum + item.quantity, 0).toLocaleString('fa-IR')} عدد`,
          ...(order.appliedDiscountCode ? [`تخفیف ${escapeHtml(order.appliedDiscountCode)}: ${order.discount.toLocaleString('fa-IR')} تومان`] : []),
          `💰 مبلغ قابل پرداخت: <b>${order.total.toLocaleString('fa-IR')} تومان</b>`,
          `📍 ${escapeHtml(fullAddress(draft))}`,
          '',
          methods.length ? 'برای تکمیل، مبلغ را کارت‌به‌کارت واریز کنید:' : '',
          cardLines,
          '',
          methods.length ? 'بعد از واریز، «ارسال رسید» را بزنید و عکس رسید را برای بررسی بفرستید.' : 'کد سفارش را برای پیگیری نگه دارید.',
          ...(conversation.chatId.startsWith('rubika:') ? ['برای کپی، دکمهٔ مربوط را بزنید و روی عددی که می‌فرستم نگه دارید.'] : []),
          '<i>اگر پرداخت نکنید، تا ۲۴ ساعت دیگر لغو و موجودی آزاد می‌شود.</i>',
        ].join('\n'),
        invoiceButtons(conversation.chatId, order, methods),
        'HTML',
      );

      this.audit.record({
        action: 'telegram.order_created',
        entity: 'order',
        entityId: order.id,
        shopId: conversation.shopId,
        meta: { code: order.code, total: order.total, payment: 'card_to_card', chatId: conversation.chatId },
      });
      return { status: 'handled', replies: sent ? 1 : 0, kind: 'order_created' };
    } catch (error) {
      if(error instanceof DiscountError) {
        await this.send(conversation.chatId, error.message+'\nکد دیگری وارد کنید یا «حذف کد» را بفرستید.');
        return {status:'handled',replies:1,kind:'order_invalid_discount'};
      }
      await this.db.telegramConversation.update({ where: { id: conversation.id }, data: { draft: Prisma.DbNull } });
      const message = error instanceof ConflictException || error instanceof BadRequestException ? error.message : 'وضعیت را در «سفارش‌های من» بررسی کنید و در صورت نیاز با فروشنده تماس بگیرید.';
      this.logger.warn(`ثبت سفارش ناموفق (${conversation.shopId}): ${message}`);
      await this.send(conversation.chatId, message);
      return { status: 'handled', replies: 1, kind: 'order_failed' };
    }
  }

  /** /orders — سفارش‌های همین چت. */
  private async myOrders(chatId: string): Promise<HandleResult> {
    const conversation = await this.conversationFor(chatId);
    if (!conversation) {
      await this.send(chatId, 'برای شروع، لینک اختصاصی فروشگاه را باز کنید.');
      return { status: 'handled', replies: 1, kind: 'no_conversation' };
    }
    const orders = await this.orders.listForChat(conversation.shopId, chatId, 5);
    if (orders.length === 0) {
      await this.sendWithButtons(chatId, 'هنوز سفارشی ثبت نکرده‌اید.',[homeBack]);
      return { status: 'handled', replies: 1, kind: 'orders_empty' };
    }
    const labels: Record<OrderStatus, string> = {
      [OrderStatus.AWAITING_PAYMENT]: 'در انتظار پرداخت',
      [OrderStatus.RECEIPT_RECEIVED]: 'رسید دریافت شد',
      [OrderStatus.NEEDS_REVIEW]: 'در حال بررسی رسید',
      [OrderStatus.PAID]: 'پرداخت‌شده',
      [OrderStatus.PREPARING]: 'در حال آماده‌سازی',
      [OrderStatus.SHIPPED]: 'ارسال‌شده',
      [OrderStatus.COMPLETED]: 'تحویل‌شده',
      [OrderStatus.CANCELLED]: 'لغوشده',
      [OrderStatus.EXPIRED]: 'منقضی‌شده',
    };
    const lines = orders.map(order => [
      `${order.code} · ${labels[order.status]} · ${order.total.toLocaleString('fa-IR')} تومان`,
      orderItems(order.items),
    ].join('\n'));
    const unpaid = orders.filter(order => order.status === 'AWAITING_PAYMENT');
    await this.sendWithButtons(chatId, ['🧾 سفارش‌های شما:', '', lines.join('\n\n')].join('\n'),[
      ...unpaid.map(order => [{ text:'ارسال رسید ' + receiptChoice(order), data:'pay:receipt:' + order.id }]), homeBack,
    ]);
    return { status: 'handled', replies: 1, kind: 'orders' };
  }

  /** همان آستانه‌ی گزارش‌ها (reports.service) تا پنل و تلگرام یک چیز بگویند. */
  static readonly LOW_STOCK_THRESHOLD = 3;

  /**
   * اعلان فروش به فروشنده. fire-and-forget است و هرگز خطا را بالا نمی‌دهد:
   * ثبت فروش نباید به خاطر تلگرام شکست بخورد یا کند شود.
   */
  async notifySale(shopId: string, variantId: string, quantity: number): Promise<void> {
    try {
      const channel = await this.db.channel.findFirst({ where: { shopId, active: true }, select: { ownerChat: true } });
      if (!channel?.ownerChat?.trim()) return;
      const variant = await this.db.variant.findFirst({
        where: { shopId, id: variantId },
        select: { size: true, color: true, optionsJson: true, stock: true, price: true, product: { select: { title: true } } },
      });
      if (!variant) return;

      const spec = variantSpec(variant);
      const lines = [
        `🛒 فروش ثبت شد`,
        `${variant.product.title}${spec ? ` (${spec})` : ''}`,
        `${quantity.toLocaleString('fa-IR')} عدد · ${(variant.price * quantity).toLocaleString('fa-IR')} تومان`,
        `موجودی باقی‌مانده: ${variant.stock.toLocaleString('fa-IR')}`,
      ];
      if (variant.stock === 0) lines.push('❌ این محصول تمام شد.');
      else if (variant.stock <= TelegramService.LOW_STOCK_THRESHOLD) lines.push('⚠️ موجودی کم است.');

      await this.send(channel.ownerChat.trim(), lines.join('\n'));
    } catch (error) {
      this.logger.warn(`notifySale ناموفق: ${error instanceof Error ? error.message : 'unknown'}`);
    }
  }

  // ------------------------------------------------------- فروشنده → مشتری
  /**
   * چت‌هايی که فروشنده‌ی یک فروشگاه هستند.
   *
   * چرا لازم است: پیام‌های فروشنده نباید از مسیر «مشتری» رد شوند (وگرنه بات به
   * فروشنده هم پاسخ خودکار می‌داد)، و پاسخ او باید به همان مشتری برود.
   */
  private async ownerChannel(chatId: string, message: IncomingMessage) {
    const where = { ownerChat: chatId, active: true };
    const select = { id: true, shopId: true, shop: { select: { name: true } } };
    const quoted = message.reply_to_message;
    const code = TelegramService.conversationCodeFrom(quoted?.text ?? quoted?.caption ?? '')
      ?? /^\/(?:reply|chat)(?:@\w+)?\s+([a-f0-9]{6,10})\b/i.exec(message.text ?? '')?.[1];
    if (!code) return this.db.channel.findFirst({ where, select });

    // An owner can link multiple shops to one inbox. Resolve the notice
    // inside the owner's shops only, never by an arbitrary first shop.
    const channels = await this.db.channel.findMany({ where, select });
    if (channels.length < 2) return channels[0] ?? null;
    const matches = await this.db.$queryRaw<{ shopId: string }[]>`
      SELECT "shopId" FROM "TelegramConversation"
      WHERE "shopId" IN (${Prisma.join(channels.map(c => Prisma.sql`${c.shopId}::uuid`))})
        AND id::text LIKE ${code.toLowerCase().slice(0, 8) + '%'}
      LIMIT 2
    `;
    if (matches.length === 1) return channels.find(c => c.shopId === matches[0].shopId)!;
    return 'unresolved' as const;
  }

  /**
   * پیام فروشنده در چت خودش.
   *
   * سه راه برای پاسخ دادن، از آسان به سخت:
   *  ۱. **پاسخ (Reply) روی پیام اعلان**: متن نقل‌شده کد گفتگو را دارد → همان مشتری.
   *  ۲. `/reply <کد گفتگو> <متن>`: وقتی اعلان قدیمی است.
   *  ۳. `/chat <کد>`: دیدن آخرین پیام‌های آن گفتگو.
   */
  private async sellerMessage(
    channel: { id: string; shopId: string; shop: { name: string } },
    chatId: string,
    text: string,
    message: IncomingMessage,
  ): Promise<HandleResult> {
    const command = /^\/(reply|chat|help)(?:@\w+)?(?:\s+([\s\S]+))?$/u.exec(text);

    if (command?.[1] === 'help' || !text) {
      await this.send(chatId, [
        '👋 شما فروشنده‌ی این فروشگاه هستید؛ پیام‌های شما خودکار جواب نمی‌گیرند.',
        '',
        '<b>پاسخ به مشتری</b>',
        '• روی پیام اعلانِ بات «پاسخ» بزنید و متن را بنویسید.',
        '• یا: <code>/reply کد‌گفتگو متن</code>',
        '• دیدن گفتگو: <code>/chat کد‌گفتگو</code>',
        '',
        'کد گفتگو در متن اعلان است.',
      ].join('\n'), undefined, 'HTML');
      return { status: 'handled', replies: 1, kind: 'seller_help' };
    }

    if (command?.[1] === 'chat') {
      const conversation = await this.resolveConversation(channel.shopId, command[2]?.trim() ?? '');
      if (!conversation) {
        await this.send(chatId, 'کد گفتگو پیدا نشد. کد را از متن اعلان بات بردارید.');
        return { status: 'handled', replies: 1, kind: 'chat_not_found' };
      }
      const history = await this.db.chatMessage.findMany({
        where: { shopId: channel.shopId, chatId: conversation.chatId },
        orderBy: { createdAt: 'desc' },
        take: 10,
      });
      await this.send(chatId, history.length === 0
        ? 'هنوز پیامی در این گفتگو ثبت نشده است.'
        : `<b>گفتگو با ${conversation.firstName || 'مشتری'}</b>\n\n${history.reverse().map(item => `${item.direction === 'in' ? '👤 مشتری' : '🧑‍💼 شما'}: ${item.text.slice(0, 200)}`).join('\n')}`, undefined, 'HTML');
      return { status: 'handled', replies: 1, kind: 'chat_history' };
    }

    // ۱) پاسخ روی پیام اعلان
    let target: { chatId: string } | null = null;
    let body = text;

    const quoted = message.reply_to_message;
    if (quoted) {
      const code = TelegramService.conversationCodeFrom(quoted.text ?? quoted.caption ?? '');
      if (code) target = await this.resolveConversation(channel.shopId, code);
    }

    // ۲) /reply <code> <text>
    if (command?.[1] === 'reply') {
      const [rawCode, ...rest] = (command[2] ?? '').trim().split(/\s+/);
      body = rest.join(' ').trim();
      if (!rawCode || !body) {
        await this.send(chatId, 'شکل درست: <code>/reply کد‌گفتگو متن پیام</code>', undefined, 'HTML');
        return { status: 'handled', replies: 1, kind: 'reply_usage' };
      }
      target = await this.resolveConversation(channel.shopId, rawCode);
      if (!target) {
        await this.send(chatId, 'این کد گفتگو پیدا نشد یا مال فروشگاه شما نیست.');
        return { status: 'handled', replies: 1, kind: 'chat_not_found' };
      }
    }

    if (!target) {
      await this.send(chatId, [
        'برای پاسخ به مشتری، روی پیام اعلانِ بات «پاسخ» بزنید.',
        'اگر اعلان را پاک کرده‌اید: <code>/reply کد‌گفتگو متن</code>',
        'راهنما: /help',
      ].join('\n'), undefined, 'HTML');
      return { status: 'handled', replies: 1, kind: 'seller_hint' };
    }

    const delivered = await this.deliverSellerMessage(channel, target.chatId, body, chatId);
    return { status: 'handled', replies: delivered ? 1 : 0, kind: delivered ? 'seller_reply' : 'seller_reply_failed' };
  }

  /**
   * اطلاع‌دادن به مشتریانی که منتظر شارژ یک محصول بودند.
   *
   * از `CatalogService.changeStock` صدا زده می‌شود؛ یعنی هر مسیر افزایش موجودی
   * (شارژ دستی، اصلاح موجودی، بازگشت موجودی سفارش لغوشده) پوشش داده می‌شود.
   * متن پیام شامل قیمت واقعی همان لحظه و دکمه‌ی «دیدن محصول» است.
   */
  async notifyRestock(shopId: string, productId: string): Promise<number> {
    const alerts = await this.db.stockAlert.findMany({
      where: { shopId, productId, notifiedAt: null },
      take: 100,
      select: { id: true, chatId: true },
    });
    if (alerts.length === 0) return 0;

    const product = await this.db.product.findFirst({
      where: { shopId, id: productId },
      select: { id: true, title: true, variants: { where: { active: true }, select: { size: true, color: true, optionsJson: true, price: true, stock: true } } },
    });
    if (!product) return 0;

    const available = product.variants.filter(variant => variant.stock > 0);
    if (available.length === 0) return 0;

    const cheapest = [...available].sort((a, b) => a.price - b.price)[0];
    const specs = available
      .slice(0, 4)
      .map(variant => variantSpec(variant) || 'بدون سایز')
      .join('، ');
    const text = [
      `🎉 <b>${escapeHtml(product.title)}</b> دوباره موجود شد!`,
      `💰 از ${cheapest.price.toLocaleString('fa-IR')} تومان`,
      `📦 ${escapeHtml(specs)}`,
      '',
      'قبلاً خواسته بودید خبرتان کنم. تا تمام نشده سفارش را ثبت کنید.',
    ].join('\n');

    let sent = 0;
    for (const alert of alerts) {
      // ارسال با همان کانالِ گفتگو انجام می‌شود (پیشوند chatId مشخص می‌کند)؛
      // مشتری اینستاگرام/بله/روبیکا هم مثل تلگرام خبر می‌شود.
      const ok = await this.sendRestockNotice(shopId, alert.chatId, text, product.id);
      if (ok) {
        sent += 1;
        await this.db.stockAlert.update({ where: { id: alert.id }, data: { notifiedAt: new Date() } });
      }
    }
    if (sent) {
      this.audit.record({
        action: 'telegram.restock_notified', entity: 'product', entityId: productId,
        shopId, meta: { notified: sent, waiting: alerts.length },
      });
    }
    return sent;
  }

  /** ارسال اعلان شارژ موجودی با باتِ همان کانال (پیشوند chatId). */
  private async sendRestockNotice(shopId: string, chatId: string, htmlText: string, productId: string): Promise<boolean> {
    const plain = htmlText.replace(/<[^>]+>/g, '');
    if (chatId.startsWith('ig:')) {
      // lazy: InstagramService در کانتکست TelegramModule نیست (چرخه‌ی ماژول‌ها)؛
      // در زمان اجرا از کل درخت ماژول‌ها گرفته می‌شود.
      const instagram = this.moduleRef.get(InstagramService, { strict: false });
      const result = await instagram.sendFromPanel(shopId, chatId, plain);
      return result.ok;
    }
    if (chatId.startsWith('bale:')) {
      const result = await new BaleAdapter((process.env.BALE_BOT_TOKEN ?? '').trim())
        .send({ chatId: chatId.slice('bale:'.length), text: plain });
      if (!result.ok) this.logger.warn(`ارسال اعلان موجودی به بله ناموفق بود: ${result.error}`);
      return result.ok;
    }
    if (chatId.startsWith('rubika:')) {
      const result = await new RubikaAdapter((process.env.RUBIKA_BOT_TOKEN ?? '').trim())
        .send({ chatId: chatId.slice('rubika:'.length), text: plain });
      if (!result.ok) this.logger.warn(`ارسال اعلان موجودی به روبیکا ناموفق بود: ${result.error}`);
      return result.ok;
    }
    return this.sendWithButtons(chatId, htmlText, [[{ text: '🛍 دیدن و سفارش', data: `p:${productId}` }]], 'HTML');
  }

  /** A provider may split one seller response into multiple reply targets. */
  async sendSellerText(shopId: string, chatId: string, text: string, formatted = false) {
    const ids: string[] = [];
    if (chatId.startsWith('ig:')) {
      const instagram = this.moduleRef.get(InstagramService, { strict: false });
      const result = await instagram.sendFromPanel(shopId, chatId, formatted ? text : escapeHtml(text), ids);
      return { ok: result.ok, ids };
    }
    const ok = await this.send(chatId, text, undefined, formatted ? 'HTML' : undefined, ids);
    return { ok, ids };
  }

  /**
   * ارسال پیام فروشنده به مشتری و ثبت آن در تاریخچه.
   * از پنل هم همین متد استفاده می‌شود تا رفتار یکسان باشد.
   */
  async deliverSellerMessage(
    channel: { shopId: string },
    customerChat: string,
    text: string,
    actorChat?: string,
    orderId?: string,
    reply?: { id?: string; text: string; from: 'in' | 'out' } | null,
  ): Promise<boolean> {
    const body = text.trim();
    if (!body) return false;
    // نقل‌قول: بالای پیام، همان چیزی که فروشنده به آن پاسخ داده است.
    // اگر فروشنده از داخل بات جواب می‌دهد (actorChat پر است) و ریپلای صریحی
    // نداده، به آخرین پیام مشتری نقل‌قول می‌زنیم تا مشتری بداند پاسخ به کدام
    // حرفش است.
    let quotedText = (reply?.text ?? '').trim();
    let quotedFrom = reply?.from ?? '';
    if (!quotedText && actorChat) {
      const lastIn = await this.db.chatMessage.findFirst({
        where: { shopId: channel.shopId, chatId: customerChat, direction: 'in' },
        orderBy: { createdAt: 'desc' },
        select: { id: true, text: true },
      });
      if (lastIn) {
        quotedText = lastIn.text;
        quotedFrom = 'in';
      }
    }
    const quote = quotedText
      ? `↩️ <i>${escapeHtml(quotedText.slice(0, 140))}</i>\n`
      : '';
    const { ok: sent, ids } = await this.sendSellerText(
      channel.shopId, customerChat, `💬 <b>پاسخ فروشنده</b>\n${quote}${escapeHtml(body)}`, true,
    );
    if (sent) {
      await this.db.chatMessage.create({
        data: {
          shopId: channel.shopId, chatId: customerChat, direction: 'out', author: 'seller', text: body,
          providerMessageIds: ids,
          orderId: orderId ?? null,
          replyToId: reply?.id ?? null,
          replyText: quotedText.slice(0, 300),
          replyFrom: quotedFrom,
        },
        select: { id: true },
      });
      this.realtime.emitShop(channel.shopId, 'chat', { chatId: customerChat, author: 'seller' });
      this.audit.record({
        action: 'telegram.seller_reply',
        entity: 'conversation',
        entityId: customerChat,
        shopId: channel.shopId,
        meta: { via: actorChat ? 'bot' : 'panel', chars: body.length, orderId: orderId ?? null },
      });
    }
    return sent;
  }

  /** کد گفتگو از متن اعلان: بالای هر اعلان `#گفتگو a1b2c3d4` می‌آید. */
  static conversationCodeFrom(text: string): string | null {
    return /گفتگو\s*[:#]?\s*([a-f0-9]{6,10})/iu.exec(text)?.[1] ?? null;
  }

  /** کد کوتاه گفتگو که در پیام‌ها نشان داده می‌شود. */
  static conversationCode(conversationId: string): string {
    return conversationId.replace(/-/g, '').slice(0, 8);
  }

  /**
   * پیدا کردن گفتگو با کد کوتاه یا شناسه‌ی کامل.
   * اگر دو شناسه با یک کد کوتاه آغاز شوند، پیام را به هیچ‌کدام نمی‌فرستیم.
   */
  private async resolveConversation(shopId: string, code: string) {
    const clean = code.trim().toLowerCase().replace(/[^a-f0-9]/g, '');
    if (clean.length < 6) return null;
    // Prisma فیلتر startsWith روی ستون uuid نمی‌دهد، پس مقایسه‌ی متنی می‌کنیم.
    const rows = await this.db.$queryRaw<{ id: string; chatId: string; firstName: string; username: string }[]>`
      SELECT id::text AS id, "chatId", "firstName", username
      FROM "TelegramConversation"
      WHERE "shopId" = ${shopId}::uuid AND id::text LIKE ${`${clean.slice(0, 8)}%`}
      LIMIT 2
    `;
    return rows.length === 1 ? rows[0] : null;
  }

  // ---------------------------------------------------------------- اعلان فروشنده
  /**
   * اعلان به فروشنده.
   * `forceReply` برای پیام‌هایی است که احتمالاً جواب می‌خواهند (سؤال مشتری، سفارش):
   * تلگرام کادر پاسخ را خودش باز می‌کند و فروشنده فقط تایپ می‌کند.
   */
  async notifyOwner(shopId: string, text: string, forceReply = false): Promise<boolean> {
    const channel = await this.db.channel.findFirst({ where: { shopId, active: true }, select: { ownerChat: true } });
    // '' یعنی وصل‌نشده؛ بدون trim یک مقدار خالی به‌عنوان chatId به تلگرام می‌رفت.
    if (!channel?.ownerChat?.trim()) return false;
    return this.send(
      channel.ownerChat.trim(),
      text,
      forceReply ? { force_reply: true, input_field_placeholder: 'پاسخ به مشتری…' } : undefined,
    );
  }

  /** برای سفارش‌ها، پرداخت‌ها و پیام فروشنده: ارسال پیام ساده به یک چت. */
  async sendTo(chatId: string, text: string): Promise<boolean> {
    return this.send(chatId, text);
  }

  /**
   * ارسال با دکمه‌های inline. دکمه‌ها فقط به تکه‌ی آخر می‌چسبند؛ اگر پیام طولانی
   * شد، دکمه‌ی نصفه وسط پیام نمی‌آید.
   */
  private async sendWithButtons(chatId: string, text: string, buttons?: BotButton[][], parseMode?: 'HTML'): Promise<boolean> {
    const scope = this.menuScope.getStore();
    if (!buttons?.length && scope?.chatId !== chatId) return this.send(chatId,text,undefined,parseMode);
    const conversation = scope?.chatId === chatId
      ? {id:scope.conversationId}
      : await this.conversationFor(chatId);
    // A fresh user question begins a fresh menu; only a button/checkout step edits the previous one.
    if (!conversation) return this.send(chatId,text,buttons?.length?{inline_keyboard:buttons.map(row=>row.map(inlineButton))}:undefined,parseMode);
    const nonce=randomBytes(6).toString('hex');
    const actions:string[]=[];
    const encoded=(buttons??[]).map(row=>row.map(b=>b.url||b.copyText?b:{...b,data:`i:${nonce}:${actions.push(b.data??'')-1}`}));
    const anchor=scope?.chatId===chatId?scope.anchor:'';
    const external=chatId.startsWith('bale:')?new BaleAdapter((process.env.BALE_BOT_TOKEN??'').trim()):chatId.startsWith('rubika:')?new RubikaAdapter((process.env.RUBIKA_BOT_TOKEN??'').trim()):null;
    const target=external?chatId.slice(chatId.indexOf(':')+1):chatId;
    const markup:ReplyMarkup={inline_keyboard:encoded.map(row=>row.map(inlineButton))};
    const parts=splitMessage(text);
    let id='';
    if(anchor&&parts.length===1){
      const mode=TelegramService.parseModeOf(text,parseMode);
      const result=external?await external.edit(anchor,{chatId:target,text,buttons:encoded,parseMode:mode}):await this.client.editMessageText({chat_id:chatId,message_id:Number(anchor),text,...(mode?{parse_mode:mode}:{}),reply_markup:markup});
      if(result.ok||(!external&&'description' in result&&/message is not modified/i.test(String(result.description??''))))id=anchor;
    }
    if(!id){
      for(const [index,part] of parts.entries()){
        const last=index===parts.length-1;
        const mode=TelegramService.parseModeOf(part,parseMode);
        if(external){
          const result=await external.send({chatId:target,text:part,parseMode:mode,buttons:last?encoded:undefined});
          if(!result.ok)return false;
          if(last)id=result.messageId??'';
        }else{
          const body={chat_id:chatId,text:part,...(mode?{parse_mode:mode}:{}),...(last?{reply_markup:markup}:{})};
          let result=await this.client.sendMessage(body);
          if(!result.ok&&/parse entities|start tag|end tag/i.test(String(result.description??'')))result=await this.client.sendMessage({chat_id:chatId,text:TelegramService.stripTags(part),...(last?{reply_markup:markup}:{})});
          if(!result.ok)return false;
          if(last)id=result.result?.message_id == null?'':String(result.result.message_id);
        }
      }
      if(anchor&&id&&anchor!==id){
        if(external)await external.remove(target,anchor);
        else await this.client.deleteMessage(chatId,Number(anchor));
      }
    }
    // Store server-side actions, not user-supplied payloads; every revision invalidates the last one.
    await this.db.telegramConversation.update({where:{id:conversation.id},data:{interactiveState:encoded.length?{messageId:id,nonce,actions}:Prisma.DbNull}});
    if(scope?.chatId===chatId){ scope.anchor=id; scope.committed=true; }
    return true;
  }

  /**
   * ارسال با تکه‌بندی؛ نتیجه فقط برای شمارش/لاگ است و هرگز throw نمی‌شود.
   * `replyMarkup` برای `force_reply` لازم است: فروشنده با «پاسخ» روی همان پیام،
   * مستقیم به مشتری جواب می‌دهد.
   */
  private async send(
    chatId: string,
    text: string,
    replyMarkup?: ReplyMarkup,
    parseMode?: 'HTML',
    sentIds?: string[],
  ): Promise<boolean> {
    if (!sentIds && !replyMarkup && this.menuScope.getStore()?.chatId===chatId) return this.sendWithButtons(chatId,text,[],parseMode);
    if (!this.client.configured && !chatId.startsWith('bale:') && !chatId.startsWith('rubika:')) {
      this.logger.warn(`TELEGRAM_BOT_TOKEN ست نشده؛ پیام به ${chatId} ارسال نشد.`);
      return false;
    }
    let allOk = true;
    const parts = splitMessage(text);
    for (const [index, part] of parts.entries()) {
      const result = await this.sendPart(chatId, part, parseMode, index === parts.length - 1 ? replyMarkup : undefined, sentIds);
      if (!result) allOk = false;
    }
    return allOk;
  }

  /**
   * ارسال یک تکه با محافظِ قالب‌بندی.
   *
   * سه لایه‌ی محافظ، چون نمایش تگ خام برای مشتری بدتر از نبودِ بولد است:
   *  ۱. اگر متن تگ HTML دارد و `parseMode` داده نشده، خودمان HTML می‌فرستیم
   *     (تا هرگز `<b>` به‌صورت متن دیده نشود).
   *  ۲. اگر تلگرام تگ را نامعتبر بداند (`can't parse entities`)، همان متن بدون
   *     تگ فرستاده می‌شود؛ مشتری پیام خوانا می‌بیند، نه تگ خام.
   *  ۳. هر خطای دیگر فقط لاگ می‌شود.
   */
  /**
   * حالت متنِ خروجی.
   *
   * اگر متن تگ HTML دارد، همان لحظه HTML اعلام می‌شود — حتی اگر لایه‌ی بالاتر
   * فراموش کرده باشد. ریشه‌ی باگ «مشتری تگ‌های `<b>` را می‌دید» همین بود:
   * پاسخ قاعده‌محور تگ داشت ولی parse_mode همراهش نبود.
   */
  static parseModeOf(text: string, explicit?: 'HTML'): 'HTML' | undefined {
    if (explicit) return explicit;
    // Older builders may persist HTML-escaped markup (`&lt;b&gt;`). Decode for
    // detection; channel adapters decode the actual payload before rendering.
    const decoded = text.replace(/(?:&amp;)?&lt;(\/?)(b|i|u|s|code|pre)&gt;/gi, '<$1$2>');
    return /<(b|i|u|s|code|pre|a)[\s>]/i.test(decoded) ? 'HTML' : undefined;
  }

  private async sendPart(chatId: string, text: string, parseMode?: 'HTML', replyMarkup?: ReplyMarkup, sentIds?: string[]): Promise<boolean> {
    const mode = sentIds ? parseMode : TelegramService.parseModeOf(text, parseMode);
    if (chatId.startsWith('bale:') || chatId.startsWith('rubika:')) {
      const adapter = chatId.startsWith('bale:')
        ? new BaleAdapter((process.env.BALE_BOT_TOKEN ?? '').trim())
        : new RubikaAdapter((process.env.RUBIKA_BOT_TOKEN ?? '').trim());
      const keyboard = replyMarkup && 'keyboard' in replyMarkup
        ? replyMarkup.keyboard.map(row => row.map(button => ({ text: button.text, data: button.text })))
        : replyMarkup && 'inline_keyboard' in replyMarkup
          ? replyMarkup.inline_keyboard.map(row => row.map(button => ({ text: button.text, data: button.callback_data, url: button.url, copyText: button.copy_text?.text })))
          : undefined;
      const result = await adapter.send({ chatId: chatId.slice(chatId.indexOf(':') + 1), text, parseMode: mode, buttons: keyboard });
      if (result.ok && result.messageId) sentIds?.push(result.messageId);
      if (!result.ok) this.logger.warn(`ارسال پیام به ${chatId.startsWith('bale:') ? 'بله' : 'روبیکا'} ناموفق بود: ${result.error}`);
      return result.ok;
    }
    const body = { chat_id: chatId, text, ...(mode ? { parse_mode: mode } : {}) };

    let result = await this.client.sendMessage({
      ...body,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    });

    const unparsable = !result.ok && /can't parse entities|unsupported start tag|can't find end tag/i.test(result.description ?? '');
    if (unparsable) {
      this.logger.warn(`قالب‌بندی پیام برای ${chatId} پذیرفته نشد؛ نسخه‌ی بدون تگ فرستاده شد.`);
      result = await this.client.sendMessage({
        chat_id: chatId,
        text: TelegramService.stripTags(text),
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
    }

    if (!result.ok) {
      this.logger.warn(`sendMessage به ${chatId} ناموفق: ${result.error}${result.description ? ` (${result.description})` : ''}`);
      return false;
    }
    if (result.result?.message_id != null) sentIds?.push(String(result.result.message_id));
    return true;
  }

  /** حذف تگ‌های قالب‌بندی تلگرام و برگرداندن متن قابل‌خواندن. */
  static stripTags(text: string): string {
    return text
      .replace(/<\/?(b|i|u|s|code|pre)>/gi, '')
      .replace(/<a\s+href="([^"]*)"[^>]*>(.*?)<\/a>/gi, '$2 ($1)')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  /** برای اسکریپت راه‌اندازی و پنل. */
  async botIdentity(): Promise<{ configured: boolean; username: string }> {
    if (!this.client.configured) return { configured: false, username: '' };
    const me = await this.client.getMe();
    return { configured: true, username: me.ok ? (me.result.username ?? '') : '' };
  }

  async registerWebhook(url: string, secret: string) {
    return this.client.setWebhook(url, secret);
  }

  async webhookInfo() {
    return this.client.getWebhookInfo();
  }

  /**
   * آدرس عمومی خود این سرویس. اول از `PUBLIC_API_URL`، وگرنه از هدرهای درخواست
   * (روی Render پشت پروکسی، `x-forwarded-*` درست است). آدرس باید https باشد چون
   * تلگرام http را نمی‌پذیرد.
   */
  static resolvePublicUrl(headers: Record<string, string | string[] | undefined>, env = process.env): string {
    const explicit = (env.PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');
    if (explicit) return explicit;
    const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';
    const host = first(headers['x-forwarded-host']) || first(headers.host);
    const proto = first(headers['x-forwarded-proto']) || 'https';
    return host ? `${proto}://${host}` : '';
  }
}
