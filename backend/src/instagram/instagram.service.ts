import { itemSummarySelect, orderItems } from '../orders/order-summary';
import { variantSpec } from '../catalog/variant-combinations';
import { pickDefaultMethod, shippingCostFor } from '../orders/shipping';
import { DiscountError } from '../discounts/discounts';
import { forwardRef, Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { decryptCard, encryptCard } from '../payments/card-crypto';
import { PrismaService } from '../database/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { AuditService } from '../logging/audit.service';
import { AiService } from '../ai/ai.service';
import { OrdersService } from '../orders/orders.service';
import { ShopPaymentMethodsService } from '../payments/shop-payment-methods.service';
import { AutomationService } from '../automation/automation.service';
import { CartService } from '../orders/cart.service';
import { parseNumberedChoice } from '../channels/capabilities';
import { TelegramService } from '../telegram/telegram.service';
import { discover, productCodeOf, type CatalogProduct } from '../catalog/discovery';
import {
  answerIntent,
  clarifyProducts,
  composeReply,
  describeProduct,
  type BotReply,
  type BotButton,
  type BrainShop,
} from '../telegram/brain';
import { shopReply, handoffConfirmation } from '../ai/shop-reply';
import { readImage } from '../channels/channel-adapters';
import { invoiceButtons, isTextReceipt, photoPrompt } from '../orders/checkout';
import { detectIntents, type IntentId } from '../telegram/understanding';
import {
  applyInput,
  draftTitle,
  fullAddress,
  promptFor,
  startDraft,
  type OrderDraft,
} from '../telegram/order-flow';
import { helpText, welcomeText, KEYBOARD_ACTIONS } from '../telegram/menu';
import { isDeliveryConfirmation } from '../telegram/delivery';
import { createInstagramProvider, type InstagramProvider } from './instagram.provider';
import type { InstagramAccount } from './instagram.client';
import {
  instagramConfigured,
  instagramConnectable,
  readInstagramConfig,
  webhookUrl,
  type InstagramConfig,
} from './instagram.config';
import { splitInstagramMessage, toInstagramActions, toPlainText } from './format';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';

/**
 * webhook باکس‌ای‌پی؛ فقط فیلدهایی که استفاده می‌کنیم.
 *
 * قرارداد (docs/instagram/dm/webhook): بدنه یک آبجکت با `event_id`،
 * `event_type`، `account_id` و `data` است. `data.messaging` می‌تواند آرایه یا
 * یک آبجکت باشد؛ هر دو حالت را می‌خوانیم چون در نمونه‌های مستندات هر دو دیده
 * می‌شود و رد کردن یکی یعنی «پیام مشتری گم شد».
 */
export type InstagramWebhook = {
  event_id?: string;
  event_type?: string;
  account_id?: string;
  data?: unknown;
};

type InstagramMessaging = {
  sender?: { id?: string; name?: string; username?: string };
  recipient?: { id?: string };
  timestamp?: number;
  message?: {
    mid?: string;
    text?: string;
    is_echo?: boolean;
    reply_to?: { mid?: string };
    quick_reply?: { payload?: string };
    attachments?: unknown[];
  };
  postback?: { title?: string; payload?: string; mid?: string };
  reaction?: { action?: string; emoji?: string };
};

type InstagramComment = {
  id?: string;
  comment_id?: string;
  text?: string;
  sender?: { id?: string; username?: string };
  media?: { id?: string };
};

export type InstagramHandleResult =
  | { status: 'ignored'; reason: string }
  | { status: 'duplicate' }
  | { status: 'handled'; replies: number; kind?: string };

/** یک گزینه در فهرست «پیج خودت را انتخاب کن» در پنل. */
type AccountOption = {
  id: string;
  username: string;
  profilePhoto: string;
  active: boolean;
  expiresAt: string | null;
  /** پیجی که همین حالا به این فروشگاه وصل است. */
  mine: boolean;
};

/** پیج متصل به یک فروشگاه، همراه فیلدهای نمایشی. */
type LinkedAccount = {
  id: string;
  username: string;
  profilePhoto: string;
  expiresAt: string | null;
  linkedAt: string | null;
  active: boolean;
};

/** کوچک‌ترین چیزی که برای ارسال/ثبت پیام لازم است. */
type ChatTarget = { id: string; shopId: string; chatId: string };

/** پویش گفتگو؛ همان شکلی که بقیه‌ی سرویس‌ها انتظار دارند. */
type Conversation = ChatTarget & {
  id: string;
  shopId: string;
  chatId: string;
  firstName: string;
  username: string;
  profileEnrichedAt: Date | null;
  humanTakeover: boolean;
  receiptOrderId: string | null;
  draft: unknown;
  clarify: unknown;
};

/** تا این مدت پس از یک تلاش غنی‌سازی، دوباره به BoxAPI نمی‌رویم (کش). */
const PROFILE_CACHE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * کانال اینستاگرام (دایرکت) روی BoxAPI.
 *
 * چرا یک سرویس جدا و نه افزودن به `TelegramService`: مسیر تلگرام ۱۳۰۰ خط است و
 * دست‌زدن به آن یعنی ریسک برای چیزهایی که امروز کار می‌کنند (سفارش، پرداخت،
 * پاسخ فروشنده). اینجا **فقط مغز مشترک** را صدا می‌زنیم — `composeReply`،
 * `resolveReply`، `clarifyProducts`، مرحله‌های سفارش — تا پاسخ اینستاگرام و
 * تلگرام از یک منبع بیاید. آنچه مخصوص تلگرام است (کیبورد، HTML، پست فوروارد)
 * اینجا معنی ندارد.
 *
 * نکته‌ی مهم درباره‌ی تاریخچه: گفتگوی اینستاگرام در همان جدول
 * `TelegramConversation`/`ChatMessage` ذخیره می‌شود، با `chatId = "ig:<igsid>"`.
 * دلیلش این است که پنل «گفتگوها و مشتریان» — و مسیر پاسخ فروشنده — از قبل روی
 * همین جدول‌ها کار می‌کند؛ پس فروشنده پیام اینستاگرام را هم در همان صندوق
 * ورودی می‌بیند، نه در یک صفحه‌ی جدا.
 */
@Injectable()
export class InstagramService {
  private readonly logger = new Logger('Instagram');
  private readonly config: InstagramConfig;
  private readonly provider: InstagramProvider;

  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
    private readonly ai: AiService,
    // چرخه‌ی عمدی و محدود: اینستاگرام سفارش می‌سازد، سفارش‌ها با اینستاگرام اعلان می‌دهند.
    @Inject(forwardRef(() => OrdersService)) private readonly orders: OrdersService,
    @Inject(forwardRef(() => ShopPaymentMethodsService)) private readonly paymentMethods: ShopPaymentMethodsService,
    @Inject(forwardRef(() => AutomationService)) private readonly automation: AutomationService,
    @Inject(forwardRef(() => TelegramService)) private readonly telegram: TelegramService,
    private readonly subscriptions: SubscriptionsService,
    private readonly cart: CartService,
  ) {
    this.config = readInstagramConfig();
    this.provider = createInstagramProvider(this.config, this.db);
    // اگر meta درخواست شده ولی تنظیم نشده، بی‌صدا به boxapi برمی‌گردیم تا
    // پروژه بالا بیاید؛ فقط یک هشدار در لاگ می‌ماند تا معلوم باشد چرا.
    const requested = (process.env.INSTAGRAM_PROVIDER ?? 'boxapi').trim().toLowerCase();
    if (requested === 'meta' && this.config.provider !== 'meta') {
      this.logger.warn('INSTAGRAM_PROVIDER=meta ولی META_APP_ID/META_APP_SECRET ست نیست؛ اینستاگرام روی boxapi کار می‌کند.');
    }
  }

  get configured(): boolean {
    return instagramConfigured(this.config);
  }

  /** پیشوند شناسه‌ی گفتگو در دیتابیس؛ پنل از همین برای تفکیک کانال استفاده می‌کند. */
  static readonly CHAT_PREFIX = 'ig:';

  static isInstagramChat(chatId: string): boolean {
    return chatId.startsWith(InstagramService.CHAT_PREFIX);
  }

  /** `ig:17841...` ← `17841...` */
  static recipientOf(chatId: string): string {
    return chatId.startsWith(InstagramService.CHAT_PREFIX)
      ? chatId.slice(InstagramService.CHAT_PREFIX.length)
      : chatId;
  }

  /**
   * وضعیت اتصال برای پنل — **همیشه از دید همان فروشگاه**.
   *
   * توکن و سکرت هرگز برنمی‌گردند؛ فقط «ست شده یا نه». پیج هم مال همین فروشگاه
   * است (از `Channel`)، نه از env: هر فروشگاه پیج خودش را دارد.
   */
  async status(shopId: string) {
    const account = await this.account(shopId);
    const [messages, conversations, lastEvent] = await Promise.all([
      this.db.chatMessage.count({ where: { shopId, chatId: { startsWith: InstagramService.CHAT_PREFIX } } }),
      this.db.telegramConversation.count({ where: { shopId, chatId: { startsWith: InstagramService.CHAT_PREFIX } } }),
      this.db.auditLog.findFirst({
        where: { shopId, action: { startsWith: 'instagram.' } },
        orderBy: { createdAt: 'desc' },
        select: { action: true, createdAt: true },
      }),
    ]);

    const expiresAt = account?.expiresAt ?? null;
    const daysLeft = expiresAt ? Math.ceil((Date.parse(expiresAt) - Date.now()) / 86_400_000) : null;

    return {
      /** ارائه‌دهنده‌ی فعال: boxapi (اشتراکی) یا meta (API رسمی رایگان). */
      provider: this.config.provider,
      /** سمت سرور آماده است (کلید/اپ تنظیم شده). */
      configured: this.configured,
      /** دکمه‌ی «اتصال پیج» قابل استفاده است. */
      connectable: instagramConnectable(this.config),
      /** آیا همین فروشگاه پیجی وصل کرده است. */
      accountLinked: Boolean(account?.id),
      account: account
        ? {
          id: account.id,
          username: account.username,
          profilePhoto: account.profilePhoto,
          expiresAt,
          daysLeft,
          active: account.active,
          linkedAt: account.linkedAt,
        }
        : null,
      webhookUrl: webhookUrl(this.config),
      webhookUrlIsHttps: webhookUrl(this.config).startsWith('https://'),
      signatureEnforced: this.config.webhookSecret.length > 0,
      stats: { messages, conversations, lastEventAt: lastEvent?.createdAt.toISOString() ?? null, lastEventAction: lastEvent?.action ?? '' },
    };
  }

  /**
   * لینک ورود حساب برای فروشنده.
   *
   * این لینک را عمداً در `status` نمی‌فرستیم (توکن ورود داخلش است)؛ فقط با
   * درخواست احراز‌شده و هنگام کلیک برمی‌گردد. هر باز کردن، در audit ثبت می‌شود
   * تا اگر روزی پیج ناشناسی به پلتفرم وصل شد، ردش را داشته باشیم.
   */
  async connectUrl(shopId: string, userId?: string): Promise<string> {
    if (!instagramConnectable(this.config)) return '';
    await this.subscriptions.assertCanConnect(shopId);
    this.audit.record({
      action: 'instagram.connect_link_opened', entity: 'shop', entityId: shopId, shopId, userId,
      meta: { provider: this.config.provider },
    });
    if (this.config.provider === 'meta') return this.metaOAuthUrl(shopId, userId ?? '');
    return this.config.loginUrl;
  }

  /**
   * پیج‌های قابل انتخاب برای این فروشگاه.
   *
   * فهرست از BoxAPI می‌آید (`/service/accounts`) و با اتصال‌های ثبت‌شده در
   * دیتابیس تلاقی داده می‌شود:
   *   - پیج آزاد → قابل انتخاب
   *   - پیج خود این فروشگاه → «وصل است»
   *   - پیج فروشگاه دیگر → **حذف می‌شود**؛ نام کاربری پیج دیگران نباید در پنل
   *     این فروشگاه دیده شود.
   */
  async accounts(shopId: string) {
    if (!this.configured) {
      return { ok: false as const, error: 'کلید API اینستاگرام روی سرور تنظیم نشده است.', items: [] as AccountOption[] };
    }
    // در Meta فهرست مرکزی نیست؛ اتصال با OAuth مستقیم انجام و همان‌جا لینک می‌شود.
    if (this.config.provider === 'meta') return { ok: true as const, items: [] as AccountOption[] };
    const listed = await this.provider.listAccounts();
    if (!listed.ok) {
      return { ok: false as const, error: `دریافت پیج‌ها از BoxAPI انجام نشد: ${listed.error}`, items: [] as AccountOption[] };
    }

    const own = await this.account(shopId);
    const taken = await this.db.channel.findMany({
      where: { instagramAccountId: { not: null } },
      select: { shopId: true, instagramAccountId: true },
    });
    const takenByOthers = new Map(
      taken
        .filter(row => row.shopId !== shopId && row.instagramAccountId)
        .map(row => [row.instagramAccountId as string, row.shopId]),
    );

    const items: AccountOption[] = [];
    for (const item of listed.data) {
      if (takenByOthers.has(item.id)) continue;
      const mine = item.id === own?.id;
      items.push({
        id: item.id,
        username: item.username,
        profilePhoto: item.profilePhoto,
        active: item.active,
        expiresAt: item.expiresAt,
        mine,
      });
    }
    return { ok: true as const, items };
  }

  /**
   * وصل‌کردن یک پیج به فروشگاه.
   *
   * اعتبارسنجی سه‌لایه است و هر سه لازم‌اند:
   *  ۱. پیج باید در فهرست حساب خودِ پلتفرم باشد (یعنی واقعاً لاگین شده).
   *  ۲. نباید به فروشگاه دیگری وصل باشد (وگرنه پیام‌های دو فروشگاه قاطی می‌شود).
   *  ۳. اگر همین فروشگاه پیج دیگری داشت، جایگزین می‌شود (فروشنده ممکن است
   *     پیجش را عوض کند) — ولی پیوستگی گفتگوها حفظ می‌شود چون کلید گفتگو
   *     `ig:<IGSID>` است نه شناسه‌ی پیج.
   */
  async link(shopId: string, accountId: string, userId?: string) {
    if (!this.configured) return { ok: false as const, error: 'کلید API اینستاگرام روی سرور تنظیم نشده است.' };
    await this.subscriptions.assertCanConnect(shopId);
    const id = accountId.trim();
    if (!id) return { ok: false as const, error: 'پیجی انتخاب نشده است.' };

    const listed = await this.provider.listAccounts();
    if (!listed.ok) return { ok: false as const, error: `دریافت پیج‌ها از BoxAPI انجام نشد: ${listed.error}` };
    const found = listed.data.find(item => item.id === id);
    if (!found) return { ok: false as const, error: 'این پیج در فهرست حساب باکس‌ای‌پی نیست؛ اول با لینک ورود، پیج را اجازه بدهید.' };

    const conflict = await this.db.channel.findFirst({
      where: { instagramAccountId: id, NOT: { shopId } },
      select: { shopId: true },
    });
    if (conflict) return { ok: false as const, error: 'این پیج قبلاً به فروشگاه دیگری وصل شده است.' };

    await this.db.channel.upsert({
      where: { shopId },
      create: {
        shopId,
        code: TelegramService.generateCode(),
        instagramAccountId: id,
        instagramProvider: 'boxapi',
        instagramUsername: found.username,
        instagramProfilePhoto: found.profilePhoto,
        instagramExpiresAt: found.expiresAt ? new Date(found.expiresAt) : null,
        instagramLinkedAt: new Date(),
      },
      update: {
        instagramAccountId: id,
        instagramProvider: 'boxapi',
        instagramAccessToken: null,
        instagramUsername: found.username,
        instagramProfilePhoto: found.profilePhoto,
        instagramExpiresAt: found.expiresAt ? new Date(found.expiresAt) : null,
        instagramLinkedAt: new Date(),
      },
    });

    this.audit.record({
      action: 'instagram.account_linked', entity: 'shop', entityId: shopId, shopId, userId,
      meta: { accountId: mask(id), username: found.username },
    });
    return { ok: true as const, username: found.username };
  }

  /** قطع اتصال پیج از این فروشگاه. پیام‌های قبلی و گفتگوها می‌مانند. */
  async unlink(shopId: string, userId?: string) {
    const channel = await this.db.channel.findFirst({
      where: { shopId },
      select: { id: true, instagramAccountId: true, instagramUsername: true },
    });
    if (!channel?.instagramAccountId) return { ok: false as const, error: 'پیجی به این فروشگاه وصل نیست.' };

    await this.db.channel.update({
      where: { id: channel.id },
      data: {
        instagramAccountId: null,
        instagramUsername: null,
        instagramProfilePhoto: null,
        instagramExpiresAt: null,
        instagramLinkedAt: null,
        instagramAccessToken: null,
      },
    });
    this.audit.record({
      action: 'instagram.account_unlinked', entity: 'shop', entityId: shopId, shopId, userId,
      meta: { accountId: mask(channel.instagramAccountId), username: channel.instagramUsername },
    });
    return { ok: true as const };
  }

  // ---------------------------------------------------------- Meta (API رسمی)

  /**
   * لینک گفتگوی OAuth متا (Instagram Login).
   *
   * `state` امضاشده است (HMAC با سکرت اپ) و shopId/userId/nonce/timestamp را
   * حمل می‌کند؛ در callback بررسی می‌شود تا مهاجم نتواند پیج را به فروشگاه
   * دیگری وصل کند (CSRF) یا state را دست‌کاری کند.
   */
  metaOAuthUrl(shopId: string, userId: string): string {
    const state = signMetaState(shopId, userId, this.config.metaAppSecret);
    const params = new URLSearchParams({
      client_id: this.config.metaAppId,
      redirect_uri: this.config.metaRedirectUri,
      scope: 'instagram_basic,instagram_business_manage_messages,instagram_business_manage_comments',
      response_type: 'code',
      state,
    });
    return `https://www.facebook.com/${this.config.metaGraphVersion}/dialog/oauth?${params.toString()}`;
  }

  /**
   * تکمیل اتصال Meta پس از بازگشت از گفتگوی OAuth.
   *
   * کد کوتاه‌مدت → توکن بلندمدت (۶۰ روزه) → `/me` برای IGSID و نام کاربری →
   * ذخیره‌ی رمزنگاری‌شده روی Channel. هیچ توکنی به کلاینت برنمی‌گردد؛ فقط
   * redirect به پنل انجام می‌شود.
   */
  async completeMetaConnect(code: string, state: string): Promise<{ ok: boolean; error?: string }> {
    const parsed = verifyMetaState(state, this.config.metaAppSecret);
    if (!parsed) return { ok: false, error: 'state نامعتبر است.' };
    const { shopId, userId } = parsed;
    const graphBase = `https://graph.facebook.com/${this.config.metaGraphVersion}`;
    const get = async (path: string) => {
      const res = await fetch(`${graphBase}/${path}`, { signal: AbortSignal.timeout(this.config.timeoutMs) }).catch(() => null);
      return res ? await res.json().catch(() => null) as Record<string, unknown> | null : null;
    };

    // ۱) کد → توکن کوتاه‌مدت
    const short = await get(`oauth/access_token?client_id=${encodeURIComponent(this.config.metaAppId)}&client_secret=${encodeURIComponent(this.config.metaAppSecret)}&redirect_uri=${encodeURIComponent(this.config.metaRedirectUri)}&code=${encodeURIComponent(code)}`);
    const shortToken = typeof short?.access_token === 'string' ? short.access_token : '';
    if (!shortToken) return { ok: false, error: 'تبادل کد با متا انجام نشد.' };

    // ۲) کوتاه‌مدت → بلندمدت (۶۰ روز)
    const long = await get(`oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(this.config.metaAppId)}&client_secret=${encodeURIComponent(this.config.metaAppSecret)}&access_token=${encodeURIComponent(shortToken)}`);
    const longToken = typeof long?.access_token === 'string' ? long.access_token : '';
    if (!longToken) return { ok: false, error: 'دریافت توکن بلندمدت از متا انجام نشد.' };

    // ۳) شناسه‌ی پیج و نام کاربری
    const me = await get(`me?fields=id,username&access_token=${encodeURIComponent(longToken)}`);
    const igsid = typeof me?.id === 'string' ? me.id : '';
    const username = typeof me?.username === 'string' ? me.username : '';
    if (!igsid) return { ok: false, error: 'شناسه‌ی پیج از متا خوانده نشد.' };

    const conflict = await this.db.channel.findFirst({
      where: { instagramAccountId: igsid, NOT: { shopId } },
      select: { shopId: true },
    });
    if (conflict) return { ok: false, error: 'این پیج قبلاً به فروشگاه دیگری وصل شده است.' };

    await this.db.channel.upsert({
      where: { shopId },
      create: {
        shopId,
        code: TelegramService.generateCode(),
        instagramAccountId: igsid,
        instagramProvider: 'meta',
        instagramAccessToken: encryptCard(longToken),
        instagramUsername: username,
        instagramExpiresAt: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
        instagramLinkedAt: new Date(),
      },
      update: {
        instagramAccountId: igsid,
        instagramProvider: 'meta',
        instagramAccessToken: encryptCard(longToken),
        instagramUsername: username,
        instagramExpiresAt: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
        instagramLinkedAt: new Date(),
      },
    });
    this.audit.record({
      action: 'instagram.meta_connected', entity: 'shop', entityId: shopId, shopId, userId,
      meta: { accountId: mask(igsid), username },
    });
    return { ok: true };
  }

  /**
   * تمدید دوره‌ای توکن‌های بلندمدت Meta (هر ۲۴ ساعت؛ توکن ۶۰ روز اعتبار دارد
   * و با همین تبادل، ۶۰ روز دیگر تمدید می‌شود). توکن باطل‌شده (کد ۱۹۰) پاک
   * می‌شود تا فروشنده دوباره وصل شود.
   */
  onModuleInit() {
    if (this.config.provider !== 'meta') return;
    const timer = setInterval(() => { void this.refreshMetaTokens().catch(() => undefined); }, 24 * 60 * 60 * 1000);
    timer.unref();
    // یک بار هم زودهنگام برای توکن‌هایی که نزدیک انقضاست.
    setTimeout(() => { void this.refreshMetaTokens().catch(() => undefined); }, 60_000).unref();
  }

  async refreshMetaTokens(): Promise<{ checked: number; refreshed: number; invalid: number }> {
    const soon = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const rows = await this.db.channel.findMany({
      where: { instagramProvider: 'meta', instagramAccessToken: { not: null }, instagramExpiresAt: { lt: soon } },
      select: { id: true, shopId: true, instagramAccessToken: true },
    }).catch(() => []);
    let refreshed = 0;
    let invalid = 0;
    for (const row of rows) {
      if (!row.instagramAccessToken) continue;
      let token = '';
      try { token = decryptCard(row.instagramAccessToken); } catch { token = ''; }
      if (!token) continue;
      const url = `https://graph.facebook.com/${this.config.metaGraphVersion}/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(this.config.metaAppId)}&client_secret=${encodeURIComponent(this.config.metaAppSecret)}&access_token=${encodeURIComponent(token)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(this.config.timeoutMs) }).catch(() => null);
      const payload = res ? await res.json().catch(() => null) as { access_token?: string; error?: { code?: number } } | null : null;
      if (payload?.access_token) {
        await this.db.channel.update({
          where: { id: row.id },
          data: {
            instagramAccessToken: encryptCard(payload.access_token),
            instagramExpiresAt: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
          },
        }).catch(() => undefined);
        refreshed += 1;
      } else if (payload?.error?.code === 190) {
        await this.db.channel.update({
          where: { id: row.id },
          data: { instagramAccessToken: null, instagramExpiresAt: new Date(0) },
        }).catch(() => undefined);
        invalid += 1;
        this.audit.record({ action: 'instagram.meta_token_invalid', entity: 'shop', entityId: row.shopId, shopId: row.shopId, meta: {} });
      }
    }
    if (rows.length > 0) {
      this.logger.log(`تمدید توکن Meta: ${rows.length} بررسی، ${refreshed} تمدید، ${invalid} باطل`);
    }
    return { checked: rows.length, refreshed, invalid };
  }

  /**
   * پردازش webhook متا (فرمت رسمی: entry[].changes[]).
   *
   * پیام‌ها و کامنت‌ها به همان مسیرهای BoxAPI می‌روند (`handleMessaging` و
   * `handleComment` + اتوماسیون) تا رفتار دو ارائه‌دهنده یکسان بماند.
   * dedupe با mid پیام / comment_id روی جدول InstagramEvent.
   */
  async handleMetaWebhook(payload: unknown): Promise<InstagramHandleResult> {
    if (!this.configured) return { status: 'ignored', reason: 'not_configured' };
    const root = (payload ?? {}) as { entry?: unknown[] };
    const entries = Array.isArray(root.entry) ? root.entry : [];
    let handled = 0;
    let replies = 0;
    for (const entryRaw of entries) {
      const entry = (entryRaw ?? {}) as { id?: string; changes?: unknown[] };
      const accountId = String(entry.id ?? '').trim();
      if (!accountId) continue;
      const shopId = await this.resolveShop(accountId);
      if (!shopId) {
        this.audit.record({ action: 'instagram.unrouted', entity: 'webhook', meta: { accountId: mask(accountId), eventType: 'meta' } });
        continue;
      }
      if (!(await this.subscriptions.botAccess(shopId)).active) continue;
      const changes = Array.isArray(entry.changes) ? entry.changes : [];
      for (const changeRaw of changes) {
        const change = (changeRaw ?? {}) as { field?: string; value?: Record<string, unknown> };
        const value = change.value ?? {};
        if (change.field === 'messages') {
          const item = metaMessageToMessaging(value);
          if (!item) continue;
          const mid = (item.message?.mid ?? '').trim();
          if (mid && !(await this.markMetaEvent(mid, 'messages'))) continue;
          const result = await this.handleMessaging(shopId, item).catch(() => null);
          if (result?.status === 'handled') { handled += 1; replies += result.replies; }
        } else if (change.field === 'comments') {
          const item = metaCommentToComment(value);
          if (!item) continue;
          const commentId = (item.comment_id ?? '').trim();
          if (commentId && !(await this.markMetaEvent(commentId, 'comments'))) continue;
          await this.automation.processComment(shopId, {
            commentId,
            mediaId: (item.media?.id ?? '').trim(),
            senderId: (item.sender?.id ?? '').trim(),
            text: (item.text ?? '').trim(),
            rawJson: item,
          }).catch(() => undefined);
          await this.handleComment(shopId, item).catch(() => undefined);
          handled += 1;
          replies += 1;
        }
      }
    }
    return handled > 0 ? { status: 'handled', replies, kind: 'meta' } : { status: 'ignored', reason: 'no_meta_events' };
  }

  /** ثبت dedupe برای رویدادهای متا؛ false یعنی تکراری است. */
  private async markMetaEvent(eventId: string, eventType: string): Promise<boolean> {
    try {
      await this.db.instagramEvent.create({ data: { eventId: eventId.slice(0, 200), eventType } });
      return true;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return false;
      return true; // خطای غیرتکراری نباید پیام را گم کند
    }
  }

  /** پیج متصلِ همین فروشگاه؛ تنها منبع مجاز برای `account_id` در هر ارسال. */
  private async account(shopId: string): Promise<LinkedAccount | null> {
    const channel = await this.db.channel.findFirst({
      where: { shopId, instagramAccountId: { not: null } },
      select: {
        instagramAccountId: true,
        instagramUsername: true,
        instagramProfilePhoto: true,
        instagramExpiresAt: true,
        instagramLinkedAt: true,
        active: true,
      },
    });
    if (!channel?.instagramAccountId) return null;
    return {
      id: channel.instagramAccountId,
      username: channel.instagramUsername ?? '',
      profilePhoto: channel.instagramProfilePhoto ?? '',
      expiresAt: channel.instagramExpiresAt?.toISOString() ?? null,
      linkedAt: channel.instagramLinkedAt?.toISOString() ?? null,
      active: channel.active,
    };
  }

  /**
   * ارسال پیام آزمایشی به یک شناسه‌ی گیرنده.
   *
   * چرا لازم است: فروشنده بعد از اتصال راهی ندارد بفهمد «واقعاً وصل شده یا نه».
   * شناسه‌ی گیرنده (IGSID) را فقط از گفتگوهای همان پیج می‌شود گرفت؛ پس پنل
   * توضیح می‌دهد که اول از خود پیج یک پیام بفرستید.
   */
  async sendTest(shopId: string, recipientId: string) {
    if (!this.configured) return { ok: false as const, error: 'کلید API اینستاگرام روی سرور تنظیم نشده است.' };
    const account = await this.account(shopId);
    if (!account) return { ok: false as const, error: 'اول پیج اینستاگرام فروشگاه را وصل کنید.' };
    const target = recipientId.trim();
    if (!/^\d{5,32}$/.test(target)) return { ok: false as const, error: 'شناسه‌ی گیرنده باید عددی باشد (IGSID).' };

    const result = await this.provider.sendMessage(account.id, {
      recipientId: target,
      message: 'پیام آزمایشی از سلورا — اتصال اینستاگرام درست کار می‌کند ✅',
    });
    this.audit.record({
      action: result.ok ? 'instagram.test_sent' : 'instagram.test_failed',
      entity: 'shop', entityId: shopId, shopId,
      meta: { recipientId: target, error: result.ok ? null : result.error },
    });
    return result.ok
      ? { ok: true as const, message: 'پیام آزمایشی ارسال شد.' }
      : { ok: false as const, error: `ارسال نشد: ${result.error}` };
  }

  // ------------------------------------------------------------- ورودی webhook
  /**
   * پردازش یک رویداد webhook.
   *
   * کنترلر بعد از بررسی امضا این را صدا می‌زند. `event_id` اتمیک قفل می‌شود؛
   * BoxAPI تا ۳ بار در ۶۰ ثانیه دوباره می‌فرستد و بدون این قفل، مشتری جواب
   * تکراری می‌گرفت.
   */
  async handleWebhook(payload: InstagramWebhook): Promise<InstagramHandleResult> {
    if (!this.configured) {
      this.audit.record({ action: 'instagram.not_configured', entity: 'webhook', meta: { eventType: payload.event_type ?? null } });
      return { status: 'ignored', reason: 'not_configured' };
    }

    const eventId = (payload.event_id ?? '').trim();
    if (eventId) {
      try {
        const record = { eventId: eventId.slice(0, 200), eventType: (payload.event_type ?? '').slice(0, 60) };
        try {
          await this.db.instagramEvent.create({ data: { ...record, payload: safeJson(payload).slice(0, 4000) } });
        } catch (error) {
          // ستون `payload` تازه اضافه شده؛ اگر مهاجرت هنوز روی این محیط اجرا نشده
          // باشد نباید پیام مشتری از دست برود. یک‌بار بدون بدنه تلاش می‌کنیم.
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw error;
          await this.db.instagramEvent.create({ data: record });
        }
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return { status: 'duplicate' };
        this.logger.error(`ثبت رویداد ${eventId} ناموفق: ${error instanceof Error ? error.message : 'unknown'}`);
        return { status: 'ignored', reason: 'persist_failed' };
      }
    }

    const accountId = (payload.account_id ?? '').trim();
    const shopId = await this.resolveShop(accountId);
    if (!shopId) {
      this.audit.record({ action: 'instagram.unrouted', entity: 'webhook', meta: { accountId: mask(accountId), eventType: payload.event_type ?? null } });
      return { status: 'ignored', reason: 'unrouted_account' };
    }
    if (!(await this.subscriptions.botAccess(shopId)).active) {
      this.audit.record({ action: 'instagram.subscription_expired', entity: 'webhook', shopId, meta: { eventType: payload.event_type ?? null } });
      return { status: 'ignored', reason: 'subscription_expired' };
    }

    const type = (payload.event_type ?? '').trim();
    // رویدادهای دایرکت همیشه با `event_type: messaging` نمی‌آیند؛ BoxAPI برای
    // پیام‌ها `action.send_message` و شکل‌های تودرتوی دیگری هم می‌فرستد. اگر فقط
    // به نام نوع تکیه کنیم، پیام مشتری بی‌صدا دور ریخته می‌شود (دقیقاً همان
    // «دایرکت دادم ولی چیزی نیامد»). پس اول بر اساس نوع می‌خوانیم و اگر پیامی
    // پیدا نشد، بدنه را عمیق می‌گردیم.
    const direct = type === 'messaging' || type === 'messaging_postbacks'
      ? asArray<InstagramMessaging>(extract(payload.data, 'messaging'))
      : [];
    // A public comment has a sender and text too. Never reinterpret it as a DM.
    const items = type === 'comments' ? [] : direct.length > 0 ? direct : collectMessages(payload);
    if (items.length > 0) {
      let replies = 0;
      let handled = 0;
      let lastKind: string | undefined;
      let lastIgnored = '';
      for (const item of items) {
        const result = await this.handleMessaging(shopId, item).catch(error => {
          this.logger.error(`پردازش پیام اینستاگرام ناموفق: ${error instanceof Error ? error.message : 'unknown'}`);
          return { status: 'ignored', reason: 'handler_error' } as InstagramHandleResult;
        });
        if (result.status === 'handled') {
          handled += 1;
          replies += result.replies;
          lastKind = result.kind;
        } else if (result.status === 'ignored') {
          lastIgnored = result.reason;
        }
      }
      // اگر هیچ پیامی پردازش نشد (مثلاً همه اکوی خود پیج بودند) وضعیت را
      // «handled» گزارش نکنیم؛ وگرنه لاگ می‌گوید کار انجام شد و کسی دنبال علت
      // «پاسخی نیامد» نمی‌رود.
      if (handled === 0) return { status: 'ignored', reason: lastIgnored || 'no_messaging' };
      return { status: 'handled', replies, kind: lastKind ?? type };
    }

    if (type === 'comments') {
      const items = asArray<InstagramComment>(extract(payload.data, 'comments'));
      for (const item of items) {
        // ثبت رویداد خام + اتوماسیون کامنت→دایرکت (idempotent روی comment_id).
        await this.automation.processComment(shopId, {
          commentId: (item.comment_id ?? item.id ?? '').trim(),
          mediaId: (item.media?.id ?? '').trim(),
          senderId: (item.sender?.id ?? '').trim(),
          text: (item.text ?? '').trim(),
          rawJson: item,
        }).catch(() => undefined);
        await this.handleComment(shopId, item).catch(() => undefined);
      }
      return { status: 'handled', replies: items.length, kind: 'comments' };
    }

    // نتیجه‌ی آسنکرون `show_profile`: نام/نام کاربری/عکس پروفایل مشتری.
    // این تنها منبع رسمی نام مشتری است (Data API ممنوع).
    if (type === 'show_profile' || type === 'profile') {
      const profile = extractProfile(payload.data);
      if (profile) {
        await this.applyProfile(shopId, profile);
        return { status: 'handled', replies: 0, kind: 'profile' };
      }
      return { status: 'ignored', reason: 'profile_empty' };
    }

    // mention/action.* را می‌خوانیم و فقط ثبت می‌کنیم؛ پاسخ خودکار به mention
    // بدون درخواست صریح فروشنده، اسپم محسوب می‌شود.
    this.audit.record({ action: 'instagram.event_ignored', entity: 'webhook', shopId, meta: { eventType: type || 'unknown' } });
    return { status: 'ignored', reason: 'unsupported_event' };
  }

  /**
   * آخرین رویدادهای webhookِ همین فروشگاه، خلاصه‌شده برای عیب‌یابی.
   *
   * فیلتر با `contains` روی بدنه‌ی خام انجام می‌شود چون جدول رویدادها عمومی است
   * و ستون حساب ندارد؛ وگرنه رویداد فروشگاه دیگر هم دیده می‌شد.
   */
  async recentEvents(shopId: string) {
    const channel = await this.db.channel.findUnique({
      where: { shopId },
      select: { instagramAccountId: true },
    });
    const accountId = channel?.instagramAccountId ?? '';
    if (!accountId) return { ok: true as const, items: [] as { eventType: string; at: string; summary: string }[] };

    const rows = await this.db.instagramEvent.findMany({
      where: { payload: { contains: accountId } },
      orderBy: { receivedAt: 'desc' },
      take: 10,
      select: { eventType: true, receivedAt: true, payload: true },
    });

    return {
      ok: true as const,
      items: rows.map(row => ({
        eventType: row.eventType || '—',
        at: row.receivedAt.toISOString(),
        summary: summarizeEvent(row.payload ?? ''),
      })),
    };
  }

  /**
   * کدام فروشگاه صاحب این حساب است.
   *
   * فقط از دیتابیس: پیج با انتخاب صاحبش در پنل به فروشگاه وصل می‌شود. نسخه‌ی
   * اول این تابع، پیام حساب ناشناس را خودکار به «فروشگاه پیش‌فرض» می‌چسباند؛
   * برای پنل چندفروشگاهی خطرناک است: پیام مشتری یک فروشگاه می‌توانست در گفتگوی
   * فروشگاه دیگر بنشیند. حالا حساب ناشناس فقط ثبت و لاگ می‌شود تا فروشنده از
   * پنل وصلش کند.
   */
  private async resolveShop(accountId: string): Promise<string | null> {
    if (!accountId) return null;
    const channel = await this.db.channel.findFirst({
      where: { instagramAccountId: accountId, shop: { is: { active: true } } },
      select: { shopId: true, active: true },
    });
    return channel?.active ? channel.shopId : null;
  }

  // ------------------------------------------------------------------- دایرکت
  private async handleMessaging(shopId: string, item: InstagramMessaging): Promise<InstagramHandleResult> {
    const senderId = (item.sender?.id ?? '').trim();
    if (!senderId) return { status: 'ignored', reason: 'no_sender' };
    // اکوی پیام خودمان/فروشنده: اگر دوباره پردازش شود، بات به خودش جواب می‌دهد.
    if (item.message?.is_echo) return { status: 'ignored', reason: 'echo' };
    // پیام خود پیج (بدون پرچم echo): با شناسه‌ی پیجِ همین فروشگاه مقایسه می‌شود.
    const account = await this.account(shopId);
    if (item.sender?.id && account && item.sender.id === account.id) return { status: 'ignored', reason: 'self' };

    const chatId = `${InstagramService.CHAT_PREFIX}${senderId}`;
    const conversation = await this.conversation(
      shopId, chatId,
      item.sender?.name ?? '',
      item.sender?.username ?? '',
    );
    // اگر webhook نام یا نام کاربری نفرستاده بود، از BoxAPI Data API بگیر و
    // ذخیره کن تا در «مشتریان» و «گفتگوها» نام پیج دیده شود، نه نام مستعار.
    // این کار پس‌زمینه‌ای است و هرگز پاسخ به مشتری را معطل نمی‌کند؛ کشِ
    // `profileEnrichedAt` هم نمی‌گذارد برای یک مشتری تکراری به BoxAPI برویم.
    if ((!conversation.firstName || !conversation.username) && !this.profileCacheFresh(conversation.profileEnrichedAt)) {
      void this.enrichProfile(conversation.id, senderId);
    }

    const replyId = item.message?.reply_to?.mid;
    if (replyId) {
      const routed = await this.telegram.routeSellerReply(
        conversation, { id: String(replyId) }, item.message?.text ?? '', value => this.send(conversation, value),
      );
      if (routed) return routed;
    }

    // take-over: فروشنده گفتگو را در دست گرفته؛ بات خودکار جواب نمی‌دهد.
    if (conversation.humanTakeover) {
      const text = (item.message?.text ?? '').trim();
      if (text) {
        await this.db.chatMessage.create({
          data: { shopId, chatId, direction: 'in', author: 'customer', text },
        }).catch(() => undefined);
      }
      return { status: 'handled', replies: 0, kind: 'human_takeover' };
    }

    const payload = item.postback?.payload ?? item.message?.quick_reply?.payload ?? '';
    if (payload) return this.handlePayload(conversation, payload);

    const text = (item.message?.text ?? item.postback?.title ?? '').trim();

    if (conversation.receiptOrderId) {
      if (/^(لغو|انصراف|بازگشت)$/.test(text)) {
        await this.db.telegramConversation.update({where:{id:conversation.id}, data:{receiptOrderId:null}});
        const sent = await this.send(conversation,'از مرحلهٔ ارسال رسید خارج شدید. سفارش شما تغییری نکرد.');
        return { status:'handled', replies:sent ? 1 : 0, kind:'receipt_cancelled' };
      }
      const attachments = item.message?.attachments as {type?:string; payload?:{url?:string}}[] | undefined;
      const url = attachments?.find(file=>file?.type==='image')?.payload?.url;
      if (url && URL.canParse(url) && /(^|\.)(cdninstagram\.com|fbcdn\.net|fbsbx\.com)$/i.test(new URL(url).hostname)) {
        const image = await readImage(url).catch(()=>null);
        if (image) return this.telegram.processReceiptPhoto(conversation,image,(message,buttons)=>this.send(conversation,message,buttons));
      }
      const sent = await this.send(conversation,photoPrompt+' برای خروج «لغو» را بنویسید.');
      return { status:'handled', replies:sent ? 1 : 0, kind:'receipt_photo_required' };
    }

    // پست فورواردشده به دایرکت: مشتری پست را share کرده و لینکش در متن یا
    // داخل پیوست آمده. اگر آن پست به محصولی لینک شده باشد، اطلاعات همان
    // محصول (قیمت/موجودی واریانت‌ها) را می‌فرستیم؛ وگرنه به مغز بات می‌رود.
    const postShortcode = findPostShortcode(text) ?? findPostShortcodeInAttachments(item.message?.attachments);
    if (postShortcode) {
      const replied = await this.replyForPostLink(conversation, shopId, postShortcode);
      if (replied) return { status: 'handled', replies: 1, kind: 'post_link' };
    }

    // پیوست بدون متن (عکس/ویدیو/استوری ریپلای) — مغز بات فقط متن می‌خواند،
    // پس صادقانه می‌گوییم چه چیزی دیدیم، به‌جای سکوت.
    if (!text) {
      if (item.message?.attachments?.length) {
        const sent = await this.send(conversation, '🙏 عکس‌تان رسید. برای اینکه دقیق راهنمایی کنم، نام یا کد محصول را بنویسید.');
        return { status: 'handled', replies: sent ? 1 : 0, kind: 'attachment' };
      }
      return { status: 'ignored', reason: 'unsupported_type' };
    }

    return this.customerMessage(conversation, text);
  }

  /** گفتگو را می‌سازد/به‌روز می‌کند؛ `chatId` یکتاست. */
  private async conversation(shopId: string, chatId: string, name: string, username = ''): Promise<Conversation> {
    const displayName = name.trim().slice(0, 80);
    const handle = username.trim().replace(/^@/, '').slice(0, 80);
    const row = await this.db.telegramConversation.upsert({
      where: { shopId_chatId: { shopId, chatId } },
      create: { shopId, chatId, firstName: displayName, username: handle },
      update: {
        lastSeenAt: new Date(),
        messageCount: { increment: 1 },
        ...(displayName ? { firstName: displayName } : {}),
        ...(handle ? { username: handle } : {}),
      },
      select: { id: true, shopId: true, chatId: true, firstName: true, username: true, profileEnrichedAt: true, humanTakeover: true, receiptOrderId:true, draft: true, clarify: true },
    });
    return row;
  }

  /** آیا تلاش قبلی غنی‌سازی تازه است و نباید دوباره به BoxAPI رفت؟ */
  private profileCacheFresh(enrichedAt: Date | null): boolean {
    return Boolean(enrichedAt) && Date.now() - enrichedAt!.getTime() < PROFILE_CACHE_MS;
  }

  /**
   * تکمیل نام/نام کاربری مشتری اینستاگرام از BoxAPI Data API.
   *
   * مستندات: `POST /api/instagram/user/get_info_by_id` با `{ id: <IGSID> }`
   * خروجی `response.body.user` با فیلدهای `username` و `full_name` می‌دهد
   * (https://boxapi.ir/docs/instagram/get-info-by-id/). این توکن با کلید DM
   * فرق دارد و در متغیر `BOXAPI_DATA_TOKEN` می‌آید؛ اگر ست نشده باشد، این
   * تابع بی‌صدا رد می‌شود و نام مستعار پایدار نمایش داده می‌شود.
   *
   * کش: `profileEnrichedAt` بعد از **هر** تلاش (موفق یا ناموفق) ثبت می‌شود تا
   * برای مشتری‌ای که BoxAPI برایش پاسخی ندارد، هر پیام یک فراخوانی نسازد.
   */
  private async enrichProfile(conversationId: string, igsid: string): Promise<boolean> {
    try {
      const conversation = await this.db.telegramConversation.findFirst({
        where: { id: conversationId },
        select: { shopId: true },
      });
      if (!conversation) return false;
      const account = await this.account(conversation.shopId);
      if (!account) return false;
      // ۱) مسیر همگام (Meta): مستقیم بگیر و همان‌جا اعمال کن.
      const sync = await this.provider.getProfile(account.id, igsid);
      if (sync.ok) {
        await this.applyProfile(conversation.shopId, {
          senderId: igsid,
          username: sync.data.username,
          name: sync.data.fullName,
          profilePic: sync.data.profilePic,
        });
        await this.db.telegramConversation.update({
          where: { id: conversationId },
          data: { profileEnrichedAt: new Date() },
        });
        return true;
      }
      // ۲) مسیر ناهمگام (BoxAPI): درخواست ثبت می‌شود؛ نتیجه از webhook برمی‌گردد.
      const result = await this.provider.requestProfile(account.id, igsid);
      // حتی اگر درخواست ثبت نشد، کش را بزن تا هر پیام یک درخواست نسازد.
      await this.db.telegramConversation.update({
        where: { id: conversationId },
        data: { profileEnrichedAt: new Date() },
      });
      return result.ok;
    } catch {
      /* غنی‌سازی اختیاری است؛ خطا نباید هیچ‌چیز را بشکند. */
      return false;
    }
  }

  /**
   * اعمال نتیجه‌ی `show_profile` روی گفتگوی مشتری.
   * نام/نام کاربری واقعی مشتری این‌جا ذخیره می‌شود (کش در DB).
   */
  async applyProfile(shopId: string, profile: { senderId: string; username: string; name: string; profilePic: string }) {
    const chatId = `${InstagramService.CHAT_PREFIX}${profile.senderId}`;
    await this.db.telegramConversation.updateMany({
      where: { shopId, chatId },
      data: {
        profileEnrichedAt: new Date(),
        ...(profile.username ? { username: profile.username.slice(0, 80) } : {}),
        ...(profile.name ? { firstName: profile.name.slice(0, 80) } : {}),
      },
    });
    this.audit.record({
      action: 'instagram.profile_applied',
      entity: 'conversation',
      shopId,
      meta: { senderId: profile.senderId, username: profile.username || null },
    });
  }

  /**
   * تکمیل نام مشتریان قدیمی که هنوز نام/نام کاربری ندارند (backfill).
   *
   * برای گفتگوهایی که پیش از غنی‌سازی خودکار ساخته شده‌اند یا webhook نام
   * نفرستاده بود. به‌صورت ترتیبی و با سقف انجام می‌شود تا BoxAPI را بمباران
   * نکنیم؛ نتیجه برای نمایش در پنل برمی‌گردد.
   */
  async backfillProfiles(shopId: string, limit = 100, force = false): Promise<{ checked: number; updated: number; failed: number }> {
    const staleBefore = new Date(Date.now() - PROFILE_CACHE_MS);
    const rows = await this.db.telegramConversation.findMany({
      where: {
        shopId,
        chatId: { startsWith: InstagramService.CHAT_PREFIX },
        OR: [{ firstName: '' }, { username: '' }],
        ...(!force ? { AND: [{ OR: [{ profileEnrichedAt: null }, { profileEnrichedAt: { lt: staleBefore } }] }] } : {}),
      },
      orderBy: { lastSeenAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 500),
      select: { id: true, chatId: true },
    });

    let updated = 0;
    let failed = 0;
    for (const row of rows) {
      const igsid = row.chatId.slice(InstagramService.CHAT_PREFIX.length);
      if (!igsid) continue;
      const ok = await this.enrichProfile(row.id, igsid);
      if (ok) updated += 1;
      else failed += 1;
    }
    return { checked: rows.length, updated, failed };
  }

  /** ذخیره‌ی فهرستی که همین حالا فرستادیم، تا «۱» و «۲» به همان محصول‌ها بخورد. */
  private async rememberList(conversationId: string, reply: BotReply): Promise<void> {
    const picks = productPicks(reply.buttons);
    if (picks.length === 0) return;
    await this.db.telegramConversation.update({
      where: { id: conversationId },
      data: { clarify: { round: 0, listQuery: reply.listQuery ?? 'محصولات فروشگاه', picks } },
    });
  }

  /**
   * انتخاب محصول با شماره‌ی فهرست («۱»/`1`) یا کد محصول («667DF5»).
   *
   * مبنا، فهرستی است که همین حالا برای مشتری فرستاده‌ایم (`clarify.listQuery`)
   * تا شماره با همان ترتیبی که دیده یکی باشد؛ اگر حالتی نبود، کد محصول در کل
   * کاتالوگ جست‌وجو می‌شود (کد، مستقل از فهرست، یکتاست).
   */
  private async pickByOrdinalOrCode(conversation: Conversation, rawText: string): Promise<InstagramHandleResult | null> {
    const text = rawText.trim();
    if (!text || text.length > 24) return null;
    const products = await this.catalog(conversation.shopId);
    if (products.length === 0) return null;

    const state = (conversation.clarify ?? {}) as { picks?: string[]; orderVariants?: string[] };
    const picks = Array.isArray(state.picks) ? state.picks : [];
    const orderVariants = Array.isArray(state.orderVariants) ? state.orderVariants : [];

    // شماره‌ی گزینه: ارقام فارسی/عربی هم پذیرفته می‌شوند.
    const digits = text.replace(/[۰-۹]/gu, char => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(char)))
      .replace(/[٠-٩]/gu, char => String('٠١٢٣٤٥٦٧٨٩'.indexOf(char)))
      .replace(/[.،)]+$/u, '');
    let product: CatalogProduct | undefined;
    if (/^\d{1,2}$/u.test(digits)) {
      // شماره فقط وقتی معنا دارد که همین حالا فهرستی فرستاده باشیم؛ وگرنه «۱»ِ
      // تنها نباید به‌صورت تصادفی یک محصول را باز کند.
      const index = Number.parseInt(digits, 10);
      if (index < 1) return null;
      const variantId = orderVariants[index - 1];
      if (variantId) {
        return this.startOrder(conversation, variantId);
      }
      if (picks.length > 0) {
        // دقیق‌ترین حالت: همان ترتیبی که مشتری در پیام دیده.
        const id = picks[index - 1];
        product = id ? products.find(item => item.id === id) : undefined;
      }
      // بدون فهرست ذخیره‌شده، شماره را حدس نمی‌زنیم؛ ممکن است آخرین پیام بات
      // «پیدا نشد» بوده باشد و انتخاب تصادفی، بدترین پاسخ است.
      if (!product) return null;
    } else if (/^[a-z0-9]{4,8}$/iu.test(text)) {
      const wanted = text.toUpperCase();
      product = products.find(item => productCodeOf(item) === wanted || item.code?.toUpperCase() === wanted);
    }
    if (!product) return null;

    return this.sendProductDetails(conversation, product, rawText, /^\d/u.test(digits) ? 'number' : 'code');
  }

  /** توضیح محصول و انتخاب واریانت؛ متن شماره‌دار جایگزین مطمئن quick reply است. */
  private async sendProductDetails(
    conversation: Conversation,
    product: CatalogProduct,
    sourceText: string,
    via: 'number' | 'code' | 'button',
  ): Promise<InstagramHandleResult> {
    const reply = describeProduct(product, 'قیمت');
    const variantChoices = (reply.buttons ?? []).flat().flatMap(button =>
      button.data?.startsWith('ord:') ? [button.data.slice(4)] : [],
    );
    let message = reply.text;
    if (variantChoices.length > 0) {
      const optionLines = variantChoices.map((id, index) => {
        const variant = product.variants.find(item => item.id === id);
        if (!variant) return '';
        const spec = variantSpec(variant) || 'بدون مشخصه';
        return `${(index + 1).toLocaleString('fa-IR')}) ${spec} · ${variant.price.toLocaleString('fa-IR')} تومان`;
      }).filter(Boolean);
      message += `\n\nبرای شروع سفارش، شماره‌ی گزینه‌ی موجود را بفرستید:\n${optionLines.join('\n')}`;
    }
    await this.db.telegramConversation.update({
      where: { id: conversation.id },
      data: { clarify: variantChoices.length
        ? { round: 0, orderVariants: variantChoices }
        : reply.buttons?.flat().some(button => button.data?.startsWith('watch:'))
          ? { round: 0, watchProductId: product.id }
          : Prisma.DbNull },
    });
    await this.logInbound(conversation, sourceText);
    const sent = await this.send(conversation, message, reply.buttons);
    if (sent) await this.logOutbound(conversation, toPlainText(message), 'bot');
    this.audit.record({
      action: 'instagram.product_pick', entity: 'conversation', entityId: conversation.id, shopId: conversation.shopId,
      meta: { via, productId: product.id, title: product.title },
    });
    return { status: 'handled', replies: sent ? 1 : 0, kind: 'product_pick' };
  }

  /**
   * پاسخ به پست فورواردشده در دایرکت: اگر شورت‌کد به محصولی لینک شده باشد،
   * اطلاعات همان محصول (واریانت‌ها با قیمت/موجودی) را می‌فرستیم.
   * `false` یعنی پستی لینک‌شده نیست و باید به مسیر عادی برگردیم.
   */
  private async replyForPostLink(conversation: Conversation, shopId: string, shortcode: string): Promise<boolean> {
    const linked = await this.db.productPostLink.findFirst({
      where: { shopId, OR: [{ shortcode }, { mediaId: shortcode }] },
      include: { product: { include: { variants: { where: { active: true }, take: 20 } } } },
    }).catch(() => null);
    const product = linked?.product;
    if (!product) return false;
    const variantLines = product.variants.slice(0, 10).map(v => {
      const spec = Object.entries((v.optionsJson as Record<string, string>) ?? {}).map(([k, val]) => `${k}: ${val}`).join('، ');
      return `• ${spec || 'استاندارد'} — ${v.price.toLocaleString('fa-IR')} تومان (موجودی: ${v.stock.toLocaleString('fa-IR')})`;
    }).join('\n');
    const text = `🛍️ ${product.title}\n${variantLines}\nبرای ثبت سفارش همین‌جا بگویید.`;
    const sent = await this.send(conversation, text);
    if (sent) {
      this.audit.record({
        action: 'instagram.post_link_replied', entity: 'product', entityId: product.id,
        shopId, meta: { shortcode },
      });
    }
    return sent;
  }

  /**
   * همان مسیر مشتری در تلگرام: سفارش نیمه‌کاره → تأیید تحویل → مغز قاعده‌محور →
   * مدل زبانی (با سقف زمانی) → دستیار فروشنده.
   */
  private async customerMessage(conversation: Conversation, rawText: string): Promise<InstagramHandleResult> {
    if (isTextReceipt(rawText)) {
      const sent = await this.send(conversation,photoPrompt);
      return { status:'handled', replies:sent ? 1 : 0, kind:'receipt_photo_required' };
    }
    const shop = await this.shop(conversation.shopId);

    const command = /^\/(start|help|products|orders|stop)\b/u.exec(rawText);
    if (command) return this.command(conversation, shop, command[1]);

    // ۰) انتخاب سبد (تسک ۱۲): لیست شماره‌دار «۱) ثبت سفارش ۲) افزودن محصول جدید».
    const cartState = (conversation.clarify ?? {}) as { cartChoiceVariantId?: string };
    if (cartState.cartChoiceVariantId) {
      const choice = parseNumberedChoice(rawText, 2);
      if (choice === 1) {
        await this.db.telegramConversation.update({ where: { id: conversation.id }, data: { clarify: Prisma.DbNull } });
        return this.checkoutCart(conversation, cartState.cartChoiceVariantId);
      }
      if (choice === 2) {
        await this.db.telegramConversation.update({ where: { id: conversation.id }, data: { clarify: Prisma.DbNull } });
        const products = await this.catalog(conversation.shopId);
        const reply = clarifyProducts(products, 'کاتالوگ فروشگاه', 0);
        const sent = await this.send(conversation, reply.text, reply.buttons);
        return { status: 'handled', replies: sent ? 1 : 0, kind: 'cart_add_more' };
      }
      const sent = await this.send(conversation, 'لطفاً فقط عدد ۱ یا ۲ بنویسید:\n۱) ثبت سفارش\n۲) افزودن محصول جدید');
      return { status: 'handled', replies: sent ? 1 : 0, kind: 'cart_invalid_choice' };
    }

    // ۱) وسط سفارش: ورودی فقط جواب همان مرحله است.
    const draft = TelegramService.readDraft(conversation.draft);
    if (draft) {
      const escape = draft.step !== 'confirm' && /^(قیمت|موجودی|ارسال|ساعت)(?:\s|$)/u.test(rawText);
      if (escape) await this.clearDraft(conversation.id);
      else return this.continueOrder(conversation, draft, { text: rawText });
    }

    const watchState = (conversation.clarify ?? {}) as { watchProductId?: string };
    if (watchState.watchProductId && /^(خبرم کن|به من خبر بده|موجود شد خبرم کن)$/u.test(rawText.trim())) {
      return this.watchProduct(conversation, watchState.watchProductId);
    }

    // ۱.۵) انتخاب با شماره یا کد محصول.
    //      چرا لازم است: پاسخ سریع/دکمه‌ی اینستاگرام فقط در **اپ موبایل** دیده
    //      می‌شود و در نسخه‌ی وب/دسکتاپ اینستاگرام رندر نمی‌شود (محدودیت خود
    //      متا). پس مشتری وب‌کار فقط متن می‌بیند؛ اگر تایپ «۱» یا «667DF5» کار
    //      نکند، راهی برای انتخاب و ثبت سفارش ندارد.
    const picked = await this.pickByOrdinalOrCode(conversation, rawText);
    if (picked) return picked;

    // ۲) «تحویل گرفتم» قبل از هر قاعده‌ای؛ وگرنه به «ارسال و تحویل» می‌چسبد.
    if (isDeliveryConfirmation(rawText)) {
      const confirmed = await this.confirmDelivery(conversation, rawText);
      if (confirmed) return confirmed;
    }

    const products = await this.catalog(conversation.shopId);
    const round = TelegramService.clarifyRound(conversation.clarify);
    const rule = composeReply(rawText, shop, products, { round });
    const reply = await shopReply({
      db:this.db, ai:this.ai, shopId:conversation.shopId, chatId:conversation.chatId, shop, products, text:rawText, rule,
      limitExceeded:async () => {
        const over = await this.subscriptions.aiLimitExceeded(conversation.shopId);
        if (over) await this.telegram.notifyOwner(conversation.shopId, 'سقف پاسخ هوش مصنوعی پلن شما پر شده است.').catch(()=>false);
        return over;
      },
    });
    if (reply.source !== 'rules') {
      this.audit.record({ action:'instagram.ai_answer', entity:'conversation', entityId:conversation.id,
        shopId:conversation.shopId, meta:{ model:this.ai.model } });
    }

    const unclear = reply.kind === 'clarify' && (reply.reason ?? '').startsWith('unclear');
    // `picks` = همان محصول‌هایی که در همین پیام فهرست شدند، به همان ترتیب.
    // شماره‌ی مشتری («۱»، «۲»، …) با این فهرست تطبیق داده می‌شود، نه با حدس.
    const picks = productPicks(reply.buttons);
    const clarifyState = unclear
      ? { round: round + 1, last: rawText.slice(0, 200) }
      : picks.length > 0
        ? { round: 0, listQuery: reply.listQuery ?? 'محصولات فروشگاه', picks }
        : reply.listQuery
          ? { round: 0, listQuery: reply.listQuery }
          : null;
    await this.db.telegramConversation.update({
      where: { id: conversation.id },
      data: { clarify: clarifyState ?? Prisma.DbNull, lastReplySource:reply.kind==='handoff' ? 'handoff' : reply.source==='rules' ? 'fresh' : 'llm' },
    });

    // «سفارش» بدون نام محصول: کاتالوگ، بدون حدس.
    if (reply.kind === 'handoff' && /^(سفارش|خرید|سفارش بدم|می‌خوام سفارش بدم)$/u.test(rawText.trim()) && products.length > 0) {
      const catalog = clarifyProducts(products, 'محصولات فروشگاه', 0);
      await this.logInbound(conversation, rawText);
      const sent = await this.send(conversation, catalog.text, catalog.buttons);
      if (sent) await this.logOutbound(conversation, toPlainText(catalog.text), 'bot');
      return { status: 'handled', replies: sent ? 1 : 0, kind: 'catalog' };
    }

    // فهرست محصول با دکمه/پاسخ سریع می‌آید، ولی در نسخه‌ی وب اینستاگرام دکمه‌ها
    // دیده نمی‌شوند؛ یک جمله‌ی کوتاه راه دوم را نشان می‌دهد.
    // راهنمای مشتری: اول پیشنهاد اپ، بعد راه‌حل جایگزین. دکمه در نسخه‌ی وب
    // اینستاگرام رندر نمی‌شود، پس اگر مشتری وب‌کار است باید بداند بهترین تجربه
    // در اپ است — و اگر همین حالا نمی‌تواند اپ را باز کند، شماره/کد کار می‌کند.
    let text = picks.length > 1
      ? `${reply.text}\n\n📱 برای انتخاب با دکمه، این گفتگو را در اپ اینستاگرام باز کنید.`
        + '\nاگر با نسخه‌ی وب هستید، شماره (مثلاً ۱) یا کد محصول را بفرستید.'
      : reply.text;

    const recorded = await this.logInbound(conversation, rawText);
    if (recorded && reply.kind === 'handoff') text = handoffConfirmation;
    const sent = await this.send(conversation, text, reply.buttons);
    // در تاریخچه همان چیزی ثبت می‌شود که مشتری **دید** — یعنی متن بدون تگ.
    // اگر HTML مغز بات را ذخیره کنیم، پنل تگ‌های <b>/<code> را عیناً نشان می‌داد.
    if (sent) await this.logOutbound(conversation, toPlainText(text), 'bot');

    if (reply.kind === 'handoff') {
      const transcript = await this.recentTranscript(conversation, 6);
      await this.telegram.notifyOwner(conversation.shopId, [
        `🔔 <b>سؤال نیازمند پاسخ انسانی</b> — از دایرکت اینستاگرام`,
        `از: ${escapeHtml(conversation.firstName || 'مشتری اینستاگرام')}`,
        '',
        escapeHtml(rawText),
        ...(transcript.length ? ['', '<b>چند پیام آخر:</b>', ...transcript.map(line => `<i>${escapeHtml(line)}</i>`)] : []),
        '',
        '↩️ پاسخ را در پنل، بخش «گفتگوها» بدهید؛ همان‌جا با دایرکت می‌رود.',
        `#گفتگو ${TelegramService.conversationCode(conversation.id)}`,
      ].join('\n'), true).catch(() => false);
    }

    this.audit.record({
      action: 'instagram.message',
      entity: 'conversation', entityId: conversation.id, shopId: conversation.shopId,
      meta: { kind: reply.kind, reason: reply.reason ?? null, chars: rawText.length },
    });
    return { status: 'handled', replies: sent ? 1 : 0, kind: reply.kind };
  }

  private async command(conversation: Conversation, shop: BrainShop, name: string): Promise<InstagramHandleResult> {
    if (name === 'start') {
      const capabilities = [shop.shipping, shop.payment, shop.workingHours, shop.returns ?? ''].filter(item => item.trim()).length > 0
        ? ['قیمت و موجودی', 'ثبت سفارش', 'ارسال', 'پرداخت']
        : [];
      const text = welcomeText({ name: shop.name, capabilities });
      const sent = await this.send(conversation, text, [[
        { text: KEYBOARD_ACTIONS.catalog, data: 'catalog' },
        { text: KEYBOARD_ACTIONS.shipping, data: 'cl:shipping' },
      ]]);
      return { status: 'handled', replies: sent ? 1 : 0, kind: 'welcome' };
    }
    if (name === 'help') {
      const sent = await this.send(conversation, helpText(shop as never));
      return { status: 'handled', replies: sent ? 1 : 0, kind: 'help' };
    }
    if (name === 'products') {
      const products = await this.catalog(conversation.shopId);
      const reply: BotReply = products.length
        ? clarifyProducts(products, 'کاتالوگ فروشگاه', 0)
        : { kind: 'answer', text: 'فهرست محصولات هنوز خالی است؛ فروشنده به‌زودی اضافه می‌کند.' };
      await this.rememberList(conversation.id, reply);
      const text = products.length
        ? `${reply.text}\n\n📱 برای انتخاب با دکمه، این گفتگو را در اپ اینستاگرام باز کنید.`
          + '\nاگر با نسخه‌ی وب هستید، شماره (مثلاً ۱) یا کد محصول را بفرستید.'
        : reply.text;
      const sent = await this.send(conversation, text, reply.buttons);
      if (sent) await this.logOutbound(conversation, toPlainText(text), 'bot');
      return { status: 'handled', replies: sent ? 1 : 0, kind: 'catalog' };
    }
    if (name === 'orders') {
      const orders = await this.db.order.findMany({
        where: { shopId: conversation.shopId, chatId: conversation.chatId },
        orderBy: { createdAt: 'desc' }, take: 5,
        select: { code: true, status: true, total: true, items: itemSummarySelect },
      });
      const text = orders.length
        ? ['🧾 <b>سفارش‌های شما</b>', '', ...orders.map(order => `${order.code} · ${statusLabel(order.status)} · ${order.total.toLocaleString('fa-IR')} تومان\n${orderItems(order.items, escapeHtml)}`)].join('\n')
        : 'سفارشی با این حساب ثبت نشده است.';
      const sent = await this.send(conversation, text);
      return { status: 'handled', replies: sent ? 1 : 0, kind: 'my_orders' };
    }
    const sent = await this.send(conversation, 'گفتگو بسته شد. هر وقت خواستید دوباره پیام بدهید 🌿');
    return { status: 'handled', replies: sent ? 1 : 0, kind: 'stop' };
  }

  private async watchProduct(conversation: Conversation, productId: string): Promise<InstagramHandleResult> {
    const product = await this.db.product.findFirst({
      where: { shopId: conversation.shopId, id: productId, active: true },
      select: { id: true, title: true },
    });
    if (!product) {
      const sent = await this.send(conversation, 'این محصول دیگر در کاتالوگ نیست.');
      return { status: 'handled', replies: sent ? 1 : 0, kind: 'watch_gone' };
    }
    await this.db.stockAlert.upsert({
      where: { shopId_chatId_productId: { shopId: conversation.shopId, chatId: conversation.chatId, productId } },
      create: { shopId: conversation.shopId, productId, chatId: conversation.chatId, firstName: conversation.firstName },
      update: { notifiedAt: null },
    });
    await this.db.telegramConversation.update({ where: { id: conversation.id }, data: { clarify: Prisma.DbNull } });
    const sent = await this.send(conversation, `🔔 ثبت شد. به‌محض شارژ شدن «${product.title}» همین‌جا خبرتان می‌کنم.`);
    return { status: 'handled', replies: sent ? 1 : 0, kind: 'stock_watch' };
  }

  // ------------------------------------------------------------- دکمه‌ها
  /**
   * دکمه‌های بات در اینستاگرام به‌صورت postback برمی‌گردند. همان پیشوندهایی که
   * تلگرام استفاده می‌کند (`p:`، `ord:`، `flow:`، `cl:`، `pg:`، `watch:`) اینجا
   * هم کار می‌کنند تا دو کانال یک مغز داشته باشند.
   */
  private async handlePayload(conversation: Conversation, rawPayload: string): Promise<InstagramHandleResult> {
    const payload = rawPayload.trim();
    if (/^pay:(?:receipt|amount|card):[0-9a-f-]{36}(?::[0-9a-f-]{36}:\d+)?$/i.test(payload)) {
      return this.telegram.paymentAction(conversation,payload,text=>this.send(conversation,text));
    }
    if (payload.startsWith('url:')) {
      const sent = await this.send(conversation, `🔗 ${payload.slice(4)}`);
      return { status: 'handled', replies: sent ? 1 : 0, kind: 'url' };
    }

    if (payload === 'catalog') return this.command(conversation, await this.shop(conversation.shopId), 'products');

    if (payload.startsWith('cl:')) {
      const intent = payload.slice(3) as IntentId;
      const shop = await this.shop(conversation.shopId);
      const products = await this.catalog(conversation.shopId);
      const answer = answerIntent(intent, shop, products);
      await this.db.telegramConversation.update({ where: { id: conversation.id }, data: { clarify: Prisma.DbNull } });
      const sent = answer
        ? await this.send(conversation, answer.text, answer.buttons)
        : await this.send(conversation, 'این مورد را فروشنده بهتر می‌داند؛ پیامتان را برای ایشان می‌فرستم.');
      this.audit.record({ action: 'instagram.clarify_pick', entity: 'conversation', entityId: conversation.id, shopId: conversation.shopId, meta: { intent } });
      return { status: 'handled', replies: sent ? 1 : 0, kind: 'clarify_pick' };
    }

    if (payload.startsWith('pg:')) {
      const page = Math.max(0, Number.parseInt(payload.slice(3), 10) || 0);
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
      await this.rememberList(conversation.id, reply);
      const sent = await this.send(conversation, reply.text, reply.buttons);
      return { status: 'handled', replies: sent ? 1 : 0, kind: 'list_page' };
    }

    if (payload.startsWith('p:')) {
      const productId = payload.slice(2);
      const product = (await this.catalog(conversation.shopId)).find(item => item.id === productId);
      if (!product) {
        const sent = await this.send(conversation, 'این محصول دیگر موجود نیست. با نوشتن «محصولات» فهرست را ببینید.');
        return { status: 'handled', replies: sent ? 1 : 0, kind: 'product_gone' };
      }
      return this.sendProductDetails(conversation, product, 'انتخاب محصول', 'button');
    }

    if (payload.startsWith('ord:')) return this.startOrder(conversation, payload.slice(4));

    if (payload.startsWith('flow:')) {
      const draft = TelegramService.readDraft(conversation.draft);
      if (!draft) {
        const sent = await this.send(conversation, 'سفارش فعالی نیست. از فهرست محصولات شروع کنید.');
        return { status: 'handled', replies: sent ? 1 : 0, kind: 'no_draft' };
      }
      return this.continueOrder(conversation, draft, { data: payload });
    }

    if (payload.startsWith('watch:')) return this.watchProduct(conversation, payload.slice(6));

    this.audit.record({ action: 'instagram.payload_ignored', entity: 'conversation', entityId: conversation.id, shopId: conversation.shopId, meta: { payload: payload.slice(0, 80) } });
    return { status: 'ignored', reason: 'unknown_payload' };
  }

  // -------------------------------------------------------------- سفارش
  private async startOrder(conversation: Conversation, variantId: string): Promise<InstagramHandleResult> {
    const variant = await this.db.variant.findFirst({
      where: { id: variantId, shopId: conversation.shopId, active: true },
      select: { id: true, size: true, color: true, optionsJson: true, price: true, stock: true, product: { select: { id: true, title: true, active: true } } },
    });
    if (!variant || !variant.product.active) {
      const sent = await this.send(conversation, 'این محصول دیگر در دسترس نیست.');
      return { status: 'handled', replies: sent ? 1 : 0, kind: 'variant_gone' };
    }
    if (variant.stock <= 0) {
      const sent = await this.send(conversation, `${variant.product.title} موجود نیست. اگر بخواهید به فروشنده اطلاع می‌دهم.`);
      await this.telegram.notifyOwner(conversation.shopId, `🔔 درخواست محصول ناموجود (اینستاگرام): ${variant.product.title}`).catch(() => false);
      return { status: 'handled', replies: sent ? 1 : 0, kind: 'out_of_stock' };
    }
    const spec = variantSpec(variant);
    // سبد چندقلمی با لیست شماره‌دار (تسک ۱۲): اینستاگرام دکمه ندارد.
    await this.cart.add(conversation.shopId, conversation.chatId, variant.id, 1);
    const items = await this.cart.get(conversation.shopId, conversation.chatId);
    await this.db.telegramConversation.update({
      where: { id: conversation.id },
      data: { clarify: { cartChoiceVariantId: variant.id } as unknown as Prisma.InputJsonValue },
    });
    const text = `🛒 به سبد اضافه شد: ${variant.product.title}${spec ? ` (${spec})` : ''}\nسبد شما: ${items.length.toLocaleString('fa-IR')} قلم\n\n۱) ثبت سفارش\n۲) افزودن محصول جدید\n\nعدد ۱ یا ۲ را بنویسید.`;
    const sent = await this.send(conversation, text);
    this.audit.record({ action: 'instagram.cart_added', entity: 'conversation', entityId: conversation.id, shopId: conversation.shopId, meta: { variantId, title: variant.product.title, cartSize: items.length } });
    return { status: 'handled', replies: sent ? 1 : 0, kind: 'cart_added' };
  }

  private async continueOrder(
    conversation: Conversation,
    draft: OrderDraft,
    input: { text?: string; data?: string },
  ): Promise<InstagramHandleResult> {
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
        const sent=await this.send(conversation, message, prompt.buttons);
        return {status:'handled',replies:sent?1:0,kind:'order_discount'};
      }
    }
    const outcome = applyInput(draft, { text: input.text, data: input.data, telegramName: conversation.firstName });
    if (outcome.kind === 'cancel') {
      await this.clearDraft(conversation.id);
      const sent = await this.send(conversation, outcome.reply.text);
      this.audit.record({ action: 'instagram.order_cancelled', entity: 'conversation', entityId: conversation.id, shopId: conversation.shopId, meta: { title: draft.title } });
      return { status: 'handled', replies: sent ? 1 : 0, kind: 'order_cancelled' };
    }
    if (outcome.kind === 'ready') return this.finishOrder(conversation, outcome.draft);
    if (draft.step==='confirm' && outcome.draft.step!=='confirm') { delete outcome.draft.discountCode; delete outcome.draft.couponDiscount; }

    await this.saveDraft(conversation.id, outcome.draft);
    const textFallback = outcome.draft.step === 'confirm'
      ? '\n\nاگر دکمه‌ها را نمی‌بینید، برای ثبت نهایی «تأیید» و برای لغو «لغو» بنویسید.'
      : '\n\nاگر گزینه‌های پایین پیام در اینستاگرام نمایش داده نشدند، پاسخ همین مرحله را با نوشتن متن یا عدد بفرستید.';
    const message = `${outcome.reply.text}${textFallback}`;
    const sent = await this.send(conversation, message, outcome.reply.buttons);
    return { status: 'handled', replies: sent ? 1 : 0, kind: outcome.kind === 'invalid' ? 'order_invalid' : 'order_step' };
  }

  private async checkoutCart(conversation: Conversation, variantId: string): Promise<InstagramHandleResult> {
    const variant = await this.db.variant.findFirst({
      where: { id: variantId, shopId: conversation.shopId, active: true },
      select: { id: true, size: true, color: true, optionsJson: true, price: true, stock: true, product: { select: { id: true, title: true, active: true } } },
    });
    if (!variant || !variant.product.active) {
      const sent = await this.send(conversation, 'این محصول دیگر در دسترس نیست.');
      return { status: 'handled', replies: sent ? 1 : 0, kind: 'variant_gone' };
    }
    const spec = variantSpec(variant);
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
    const sent = await this.send(conversation, prompt.text, prompt.buttons);
    this.audit.record({ action: 'instagram.order_started', entity: 'conversation', entityId: conversation.id, shopId: conversation.shopId, meta: { variantId, title: variant.product.title } });
    return { status: 'handled', replies: sent ? 1 : 0, kind: 'order_started' };
  }

  private async finishOrder(conversation: Conversation, draft: OrderDraft): Promise<InstagramHandleResult> {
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
      await this.clearDraft(conversation.id);

      const methods = await this.paymentMethods.activeForCustomer(conversation.shopId).catch(()=>[]);
      const cardLines = methods.length > 0
        ? methods.map(method => [
            `شماره کارت: ${method.cardNumber.replace(/(\d{4})(?=\d)/g, '$1 ')}`,
            `به نام: ${method.holderName}`,
            method.bankName ? method.bankName : '',
            method.instruction ? method.instruction : '',
          ].filter(Boolean).join('\n')).join('\n\n')
        : 'شماره کارت فروشگاه هنوز ثبت نشده است؛ فروشنده به‌زودی اطلاعات پرداخت را می‌فرستد.';

      const text = [
        '✅ سفارش شما ساخته شد',
        'وضعیت: در انتظار پرداخت',
        '',
        `کد سفارش: ${order.code}`,
        orderItems(order.items, escapeHtml),
        ...(order.appliedDiscountCode ? [`تخفیف ${order.appliedDiscountCode}: ${order.discount.toLocaleString('fa-IR')} تومان`] : []),
        `مبلغ قابل پرداخت: ${order.total.toLocaleString('fa-IR')} تومان`,
        fullAddress(draft),
        '',
        methods.length ? 'برای تکمیل، مبلغ را کارت‌به‌کارت واریز کنید:' : '',
        cardLines,
        '',
        methods.length ? 'بعد از واریز، «ارسال رسید» را بزنید و عکس رسید را بفرستید. برای کپی، گزینهٔ مربوط را بزنید و روی عددی که می‌فرستم نگه دارید.' : 'کد سفارش را برای پیگیری نگه دارید.',
        'اگر پرداخت نکنید، تا ۲۴ ساعت دیگر لغو و موجودی آزاد می‌شود.',
      ].join('\n');
      const sent = await this.send(conversation, text, invoiceButtons(conversation.chatId,order,methods));
      await this.telegram.notifyOwner(conversation.shopId, [
        `🧾 <b>سفارش تازه از اینستاگرام</b>`,
        `کد: ${order.code} · مبلغ: ${order.total.toLocaleString('fa-IR')} تومان`,
        `مشتری: ${escapeHtml(draft.name ?? '—')} · ${draft.phone ?? '—'}`,
        `نشانی: ${escapeHtml(fullAddress(draft))}`,
      ].join('\n')).catch(() => false);

      this.audit.record({ action: 'instagram.order_created', entity: 'order', entityId: order.id, shopId: conversation.shopId, meta: { code: order.code, total: order.total, payment: 'card_to_card' } });
      return { status: 'handled', replies: sent ? 1 : 0, kind: 'order_created' };
    } catch (error) {
      if(error instanceof DiscountError) {
        await this.send(conversation, error.message+'\nکد دیگری وارد کنید یا «حذف کد» را بفرستید.');
        return {status:'handled',replies:1,kind:'order_invalid_discount'};
      }
      this.logger.warn('Order processing failed: '+(error instanceof Error ? error.name : 'unknown'));
      await this.send(conversation, 'نتوانستم ثبت سفارش را بررسی کنم. قبل از تلاش دوباره وضعیت سفارش را از فروشنده بپرسید.');
      await this.telegram.notifyOwner(conversation.shopId, 'ثبت سفارش اینستاگرام نیاز به بررسی دارد.').catch(() => false);
      return { status: 'handled', replies: 1, kind: 'order_failed' };
    }
  }

  private async confirmDelivery(conversation: Conversation, text: string): Promise<InstagramHandleResult | null> {
    const order = await this.orders.confirmDeliveryByCustomer(conversation.shopId, conversation.chatId);
    if (!order) return null;
    await this.logInbound(conversation, text);
    const message = [
      `✅ سفارش ${order.code} تحویل شد.`,
      orderItems(order.items, escapeHtml),
      'ممنون که تحویلش را تأیید کردید 🌿',
      'اگر دوست داشتید، نظرتان درباره‌ی خرید را همین‌جا بنویسید.',
    ].join('\n');
    const sent = await this.send(conversation, message);
    if (sent) await this.logOutbound(conversation, message, 'bot');
    this.audit.record({ action: 'instagram.delivery_confirmed', entity: 'order', entityId: order.id, shopId: conversation.shopId, meta: { code: order.code } });
    return { status: 'handled', replies: sent ? 1 : 0, kind: 'delivery_confirmed' };
  }

  // -------------------------------------------------------------- کامنت‌ها
  /**
   * کامنت‌ها: پاسخ عمومی فقط وقتی که مطمئنیم و مفید است.
   *
   * پرسش «قیمت؟» روی یک پست، رایج‌ترین کامنت است. اگر محصول همان پست در کاتالوگ
   * پیدا شود، قیمت همان محصول عمومی جواب داده می‌شود و مشتری به دایرکت هدایت
   * می‌شود؛ در غیر این صورت فقط ثبت می‌کنیم — پاسخ حدسی روی کامنت عمومی، آبروی
   * فروشنده است.
   */
  /**
   * پاسخ عمومی قیمت به کامنت «قیمت چنده؟» روی پستی که به محصول لینک شده.
   * محصول از روی `mediaId` پست پیدا می‌شود (هر دو ستون mediaId/shortcode
   * بررسی می‌شوند چون فروشنده ممکن است لینک یا آیدی عددی داده باشد).
   * `false` یعنی پست لینک‌شده نیست و باید به مسیر مغز بات برگردیم.
   */
  private async replyPriceForPost(shopId: string, commentId: string, mediaId: string): Promise<boolean> {
    const linked = await this.db.productPostLink.findFirst({
      where: { shopId, OR: [{ mediaId }, { shortcode: mediaId }] },
      include: { product: { include: { variants: { where: { active: true }, take: 20 } } } },
    }).catch(() => null);
    const product = linked?.product;
    if (!product) return false;
    const account = await this.account(shopId);
    if (!account) return false;
    const variantLines = product.variants.slice(0, 10).map(v => {
      const spec = Object.entries((v.optionsJson as Record<string, string>) ?? {}).map(([k, val]) => `${k}: ${val}`).join('، ');
      return `• ${spec || 'استاندارد'} — ${v.price.toLocaleString('fa-IR')} تومان (موجودی: ${v.stock.toLocaleString('fa-IR')})`;
    }).join('\n');
    const message = `🛍️ ${product.title}\n${variantLines}\nبرای سفارش، همین‌جا دایرکت بدهید 🌿`;
    const result = await this.provider.replyComment(account.id, commentId, message);
    this.audit.record({
      action: result.ok ? 'instagram.comment_price_replied' : 'instagram.comment_failed',
      entity: 'comment', shopId,
      meta: { commentId, productId: product.id, error: result.ok ? null : result.error },
    });
    return result.ok;
  }

  private async handleComment(shopId: string, comment: InstagramComment): Promise<void> {
    const commentId = (comment.comment_id ?? comment.id ?? '').trim();
    const text = (comment.text ?? '').trim();
    if (!commentId || !text) return;

    // سؤال قیمت روی پست لینک‌شده («قیمت چنده؟»): محصول از روی پست مشخص است،
    // نه از روی متن کامنت؛ پس قیمت همان محصول را عمومی جواب می‌دهیم.
    const mediaId = (comment.media?.id ?? '').trim();
    if (mediaId && detectIntents(text).some(hit => hit.id === 'price' && hit.score >= 1)) {
      await this.replyPriceForPost(shopId, commentId, mediaId);
      return;
    }

    const shop = await this.shop(shopId);
    const products = await this.catalog(shopId);
    const reply = composeReply(text, shop, products, { round: 0 });
    const product = reply.buttons?.flat().map(button => button.data).find(data => data?.startsWith('p:'));
    const title = product ? products.find(item => item.id === product.slice(2))?.title : '';

    if (reply.kind !== 'answer' && reply.kind !== 'clarify') {
      this.audit.record({ action: 'instagram.comment_skipped', entity: 'comment', shopId, meta: { commentId, kind: reply.kind } });
      return;
    }
    const message = title
      ? `${title} — ${toPlainText(reply.text).split('\n').find(line => line.includes('تومان')) ?? toPlainText(reply.text).slice(0, 180)}\n\nبرای سفارش، همین‌جا دایرکت بدهید 🌿`
      : `${toPlainText(reply.text).slice(0, 220)}\n\nبرای جزئیات بیشتر دایرکت بدهید 🌿`;
    const account = await this.account(shopId);
    if (!account) return;
    const result = await this.provider.replyComment(account.id, commentId, message);
    this.audit.record({
      action: result.ok ? 'instagram.comment_replied' : 'instagram.comment_failed',
      entity: 'comment', shopId,
      meta: { commentId, error: result.ok ? null : result.error },
    });
  }

  // -------------------------------------------------------------- ارسال
  /**
   * ارسال پاسخ مغز بات به دایرکت.
   *
   * سه کار انجام می‌دهد که اگر جا بیفتند مشتری پیام ناخوانا می‌بیند: حذف تگ‌های
   * HTML، شکستن متن بلندتر از سقف دایرکت، و نگاشت دکمه‌ها به دکمه/پاسخ سریع.
   * دکمه‌ها فقط به آخرین تکه می‌چسبند تا وسط پیام نصفه نمانند.
   */
  private async send(conversation: ChatTarget, html: string, buttons?: BotButton[][], sentIds?: string[]): Promise<boolean> {
    const recipientId = InstagramService.recipientOf(conversation.chatId);
    const actions = toInstagramActions(buttons);
    const plain = toPlainText(html);
    const withLinks = actions.links.length
      ? `${plain}\n\n${actions.links.map((link, index) => `🔗 ${index + 1}. ${link}`).join('\n')}`
      : plain;
    const parts = splitInstagramMessage(withLinks);
    if (parts.length === 0) return false;

    if (!this.configured) {
      this.logger.warn('INSTAGRAM_API_KEY ست نشده؛ پیام دایرکت ارسال نشد.');
      return false;
    }
    // پیج از فروشگاهِ همین گفتگو خوانده می‌شود؛ هرگز از env یا از فروشگاه دیگر.
    const account = await this.account(conversation.shopId);
    if (!account) {
      this.logger.warn(`فروشگاه ${conversation.shopId} پیج اینستاگرام وصل نکرده؛ پیام ارسال نشد.`);
      this.audit.record({
        action: 'instagram.send_no_account', entity: 'conversation', entityId: conversation.id,
        shopId: conversation.shopId, meta: { chatId: conversation.chatId },
      });
      return false;
    }

    let allOk = true;
    for (const [index, part] of parts.entries()) {
      const last = index === parts.length - 1;
      const result = await this.provider.sendMessage(account.id, {
        recipientId,
        message: part,
        buttons: last ? actions.buttons : undefined,
        quickReplies: last ? actions.quickReplies : undefined,
      });
      if (result.ok && sentIds) {
        const payload = result.data as { message_id?: string; mid?: string; data?: { message_id?: string; mid?: string } } | null;
        const id = payload?.message_id ?? payload?.mid ?? payload?.data?.message_id ?? payload?.data?.mid;
        if (id) sentIds.push(String(id));
      }
      if (!result.ok) {
        allOk = false;
        this.logger.warn(`ارسال دایرکت به ${mask(recipientId)} ناموفق: ${result.error}`);
        this.audit.record({
          action: 'instagram.send_failed', entity: 'conversation', entityId: conversation.id,
          shopId: conversation.shopId, meta: { error: result.error, status: result.status ?? null },
        });
      }
    }
    return allOk;
  }

  /** پیام نتیجه پرداخت به همان گفتگوی Instagram؛ Telegram Bot API برای IGSID معتبر نیست. */
  async sendOrderConfirmation(shopId: string, chatId: string, text: string) {
    if (!chatId.startsWith(InstagramService.CHAT_PREFIX)) return false;
    const conversation = await this.db.telegramConversation.findFirst({ where: { shopId, chatId }, select: { id: true, shopId: true, chatId: true, firstName: true, username: true } });
    if (!conversation) return false;
    return this.send(conversation, text);
  }

  /** ارسال پیام ساده از سمت پنل (پاسخ فروشنده). */
  async sendFromPanel(shopId: string, chatId: string, text: string, sentIds?: string[]) {
    const conversation = await this.db.telegramConversation.findFirst({
      where: { shopId, chatId },
      select: { id: true, shopId: true, chatId: true, firstName: true, username: true },
    });
    if (!conversation) return { ok: false as const, error: 'این گفتگو پیدا نشد.' };
    if (!this.configured) return { ok: false as const, error: 'کلید API اینستاگرام روی سرور تنظیم نشده است.' };
    if (!await this.account(shopId)) return { ok: false as const, error: 'پیج اینستاگرام این فروشگاه وصل نیست؛ از تنظیمات وصل کنید.' };
    const sent = await this.send(conversation, text, undefined, sentIds);
    return sent ? { ok: true as const } : { ok: false as const, error: 'ارسال دایرکت ناموفق بود؛ لاگ سرور را ببینید.' };
  }

  // -------------------------------------------------------------- کمکی‌ها
  private async shop(shopId: string): Promise<BrainShop> {
    return this.db.shop.findUniqueOrThrow({
      where: { id: shopId },
      select: { id: true, shipping: true, payment: true, workingHours: true, returns: true, handoffMessage: true, name: true, tone: true },
    }) as unknown as BrainShop;
  }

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

  private async recentTranscript(conversation: ChatTarget, take: number): Promise<string[]> {
    try {
      const rows = await this.db.chatMessage.findMany({
        where: { shopId: conversation.shopId, chatId: conversation.chatId },
        orderBy: { createdAt: 'desc' },
        take,
        select: { direction: true, text: true },
      });
      return rows.reverse().map(item => `${item.direction === 'in' ? 'مشتری' : 'فروشنده'}: ${item.text.slice(0, 120)}`);
    } catch {
      return [];
    }
  }

  private async logInbound(conversation: ChatTarget, text: string): Promise<boolean> {
    try {
      await this.db.chatMessage.create({
        data: {
          shopId: conversation.shopId,
          chatId: conversation.chatId,
          direction: 'in',
          author: 'customer',
          text: text.slice(0, 4000),
        },
      });
      this.realtime.emitShop(conversation.shopId, 'chat', { chatId: conversation.chatId, author: 'customer', channel: 'instagram' });
      return true;
    } catch (error) {
      this.logger.warn(`ثبت پیام ورودی اینستاگرام ناموفق: ${error instanceof Error ? error.message : 'unknown'}`);
      return false;
    }
  }

  private async logOutbound(conversation: ChatTarget, text: string, author: 'bot' | 'seller'): Promise<void> {
    try {
      await this.db.chatMessage.create({
        data: {
          shopId: conversation.shopId,
          chatId: conversation.chatId,
          direction: 'out',
          author,
          text: text.slice(0, 4000),
        },
      });
    } catch (error) {
      this.logger.warn(`ثبت پیام خروجی اینستاگرام ناموفق: ${error instanceof Error ? error.message : 'unknown'}`);
    }
  }

  private async saveDraft(conversationId: string, draft: OrderDraft): Promise<void> {
    await this.db.telegramConversation.update({
      where: { id: conversationId },
      data: { draft: draft as unknown as Prisma.InputJsonValue },
    });
  }

  private async clearDraft(conversationId: string): Promise<void> {
    await this.db.telegramConversation.update({ where: { id: conversationId }, data: { draft: Prisma.DbNull } });
  }
}

// ------------------------------------------------------------------ کمکی‌ها
/**
 * خلاصه‌ی یک بدنه‌ی webhook برای نمایش در پنل: نوع کلیدها، شمار پیام‌های
 * شناسایی‌شده و شناسه‌ی (ماسک‌شده‌ی) فرستنده. متن پیام مشتری عمداً نمی‌آید.
 */
function summarizeEvent(raw: string): string {
  if (!raw) return '';
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return 'بدنه خوانده نشد';
  }
  const messages = collectMessages(parsed);
  const keys = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? Object.keys(parsed as Record<string, unknown>).slice(0, 6).join(', ')
    : Array.isArray(parsed) ? 'آرایه' : typeof parsed;
  if (messages.length > 0) {
    const senders = messages.map(m => mask(String(m.sender?.id ?? ''))).filter(Boolean).slice(0, 2).join(' / ');
    const echoes = messages.filter(m => m.message?.is_echo).length;
    return `${messages.length} پیام${echoes ? ` (${echoes} اکو)` : ''} · فرستنده ${senders || '—'}`;
  }
  return `بدون پیام · کلیدها: ${keys || '—'}`;
}

/** شناسه‌ی محصول‌هایی که در دکمه‌های یک پاسخ فهرست شده‌اند، به همان ترتیب. */
function productPicks(rows?: BotButton[][]): string[] {
  return (rows ?? [])
    .flat()
    .map(button => button.data ?? '')
    .filter(data => data.startsWith('p:'))
    .map(data => data.slice(2))
    .filter(Boolean);
}

/** JSON امن برای ذخیره؛ حلقه‌ی مرجع یا BigInt نباید ثبت رویداد را بشکند. */
function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
}

/**
 * همه‌ی پیام‌های درون یک بدنه‌ی webhook، با هر شکلی که آمده باشد.
 *
 * چرا این‌قدر باز است: مستندات BoxAPI یک شکل (`data.messaging[]`) می‌دهد، ولی
 * بدنه‌ی واقعی برای هر رویداد متفاوت است (تودرتو در `data.entry[]`، یا سطح
 * بالا، یا پیام واحد با کلیدهای `sender`/`message`). اتکا به یک شکل یعنی «پیام
 * مشتری رسید ولی سایت چیزی نشان نداد». این تابع تا چند سطح می‌گردد و هر شیئی
 * که هم فرستنده و هم متن/پیام دارد را نرمال می‌کند.
 */
/**
 * استخراج نتیجه‌ی `show_profile` از بدنه‌ی webhook.
 * شکل دقیق بدنه در مستندات نیست؛ پس چند کلید رایج را امتحان می‌کنیم و
 * هرچه پیدا نشد، خالی برمی‌گردیم (بدون حدس‌زدن).
 */
function extractProfile(data: unknown): { senderId: string; username: string; name: string; profilePic: string } | null {
  const root = (data ?? {}) as Record<string, unknown>;
  const candidates: Record<string, unknown>[] = [root];
  for (const key of ['profile', 'user', 'data', 'result']) {
    const value = root[key];
    if (value && typeof value === 'object') candidates.push(value as Record<string, unknown>);
  }
  for (const candidate of candidates) {
    const senderId = String(candidate.sender_id ?? candidate.id ?? candidate.igsid ?? '').trim();
    const username = String(candidate.username ?? '').trim();
    const name = String(candidate.name ?? candidate.full_name ?? '').trim();
    const profilePic = String(candidate.profile_pic ?? candidate.profile_pic_url ?? candidate.profile_picture ?? '').trim();
    if (senderId && (username || name)) return { senderId, username, name, profilePic };
  }
  return null;
}

// ---------------------------------------------------------- Meta: state و webhook

/** امضای state برای OAuth متا: base64url(payload).hmac */
export function signMetaState(shopId: string, userId: string, secret: string): string {
  const payload = Buffer.from(JSON.stringify({ shopId, userId, nonce: randomBytes(8).toString('hex'), ts: Date.now() })).toString('base64url');
  const sig = createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

/** بررسی state؛ اگر نامعتبر یا قدیمی‌تر از ۱۰ دقیقه باشد null. */
export function verifyMetaState(state: string, secret: string): { shopId: string; userId: string } | null {
  const [payload, sig] = (state ?? '').split('.');
  if (!payload || !sig) return null;
  const expected = createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { shopId?: string; userId?: string; ts?: number };
    if (!parsed.shopId || typeof parsed.ts !== 'number') return null;
    if (Date.now() - parsed.ts > 10 * 60 * 1000) return null;
    return { shopId: parsed.shopId, userId: parsed.userId ?? '' };
  } catch {
    return null;
  }
}

/**
 * تبدیل مقدار `messages` وب‌هوک متا به `InstagramMessaging` داخلی.
 * فرمت متا: value = { sender, recipient, timestamp, message: { mid, text, attachments, quick_reply, postback } }
 */
export function metaMessageToMessaging(value: Record<string, unknown>): InstagramMessaging | null {
  const sender = (value.sender ?? {}) as { id?: string };
  const senderId = String(sender.id ?? '').trim();
  if (!senderId) return null;
  const message = (value.message ?? {}) as {
    mid?: string; text?: string;
    attachments?: unknown[];
    reply_to?: { mid?: string };
    quick_reply?: { payload?: string };
    postback?: { payload?: string; title?: string };
  };
  const attachments = Array.isArray(message.attachments) ? message.attachments : undefined;
  return {
    sender: { id: senderId },
    recipient: { id: String(((value.recipient ?? {}) as { id?: string }).id ?? '') },
    timestamp: typeof value.timestamp === 'number' ? value.timestamp : undefined,
    message: {
      mid: message.mid,
      reply_to: message.reply_to,
      text: message.text,
      attachments,
      quick_reply: message.quick_reply?.payload ? { payload: message.quick_reply.payload } : undefined,
    },
    postback: message.postback?.payload ? { payload: message.postback.payload, title: message.postback.title } : undefined,
  };
}

/**
 * تبدیل مقدار `comments` وب‌هوک متا به `InstagramComment` داخلی.
 * فرمت متا: value = { media: {id}, comment_id, text, from: {id, username} }
 */
export function metaCommentToComment(value: Record<string, unknown>): InstagramComment | null {
  const from = (value.from ?? {}) as { id?: string; username?: string };
  const commentId = String(value.comment_id ?? '').trim();
  if (!commentId) return null;
  return {
    comment_id: commentId,
    text: typeof value.text === 'string' ? value.text : '',
    sender: { id: String(from.id ?? '').trim(), username: String(from.username ?? '').trim() },
    media: { id: String(((value.media ?? {}) as { id?: string }).id ?? '').trim() },
  };
}

/**
 * استخراج شورت‌کد پست از متن دایرکت.
 *
 * مشتری وقتی پست را فوروارد/share می‌کند، لینک کامل (با پارامترهای utm و
 * cplk/srtk) در متن می‌آید؛ مثلاً:
 * `https://www.instagram.com/reel/DScNfn_CuqX/?utm_source=ig_web_copy_link&...`
 * شورت‌کد همان بخش بعد از `/p/`، `/reel/` یا `/tv/` است و پارامترها نادیده
 * گرفته می‌شوند (کاراکتر `?` در کلاس نیست، پس regex خودش آنجا می‌ایستد).
 */
export function findPostShortcode(text: string): string | null {
  if (!text) return null;
  const match = text.match(/instagram\.com\/(?:p|reel|tv)\/([A-Za-z0-9_-]{5,30})/i);
  return match ? match[1] : null;
}

/**
 * جستجوی لینک پست داخل پیوست‌ها (share پست در دایرکت ممکن است فقط پیوست
 * باشد و متن نداشته باشد). کل JSON پیوست را برای الگوی لینک می‌گردیم تا
 * هر شکل ساختاری BoxAPI/Meta پوشش داده شود.
 */
export function findPostShortcodeInAttachments(attachments: unknown[] | undefined): string | null {
  if (!attachments?.length) return null;
  try {
    return findPostShortcode(JSON.stringify(attachments));
  } catch {
    return null;
  }
}

export function collectMessages(payload: unknown): InstagramMessaging[] {
  const found: InstagramMessaging[] = [];
  const seen = new Set<unknown>();

  const visit = (node: unknown, depth: number) => {
    if (found.length >= 20 || depth > 6 || !node || typeof node !== 'object') return;
    if (seen.has(node)) return;
    seen.add(node);

    if (Array.isArray(node)) {
      for (const item of node) visit(item, depth + 1);
      return;
    }

    const record = node as Record<string, unknown>;
    const normalized = normalizeMessage(record);
    if (normalized) {
      found.push(normalized);
      return;
    }
    for (const value of Object.values(record)) visit(value, depth + 1);
  };

  visit(payload, 0);
  return found;
}

/** یک شیء نامشخص را به قالب `InstagramMessaging` تبدیل می‌کند؛ اگر پیام نبود `null`. */
function normalizeMessage(record: Record<string, unknown>): InstagramMessaging | null {
  const senderRaw = record.sender ?? record.from;
  const senderId = typeof senderRaw === 'string'
    ? senderRaw
    : (senderRaw as { id?: string } | undefined)?.id;
  const messageRaw = record.message ?? (typeof record.text === 'string' ? record : undefined);
  if (!senderId || !messageRaw || typeof messageRaw !== 'object') return null;

  const message = messageRaw as Record<string, unknown>;
  const text = typeof message.text === 'string'
    ? message.text
    : typeof message.content === 'string'
      ? message.content
      : '';
  const attachments = Array.isArray(message.attachments) ? message.attachments : undefined;
  // پیام بدون متن و بدون پیوست چیزی برای پاسخ دادن ندارد؛ رویدادهایی مثل
  // «دیده شد» یا «تایپ می‌کند» اینجا رد می‌شوند.
  if (!text && !attachments?.length) return null;

  const recipientRaw = record.recipient ?? record.to;
  const mid = message.mid ?? message.id ?? record.mid ?? record.message_id ?? record.id;

  // نام/نام کاربری ممکن است با کلیدهای مختلف بیاید (name/full_name/username/…)
    //؛ همه را امتحان می‌کنیم تا در «مشتریان» نام پیج دیده شود.
  const senderObj = (typeof senderRaw === 'object' && senderRaw !== null ? senderRaw : {}) as Record<string, unknown>;
  const pickStr = (...keys: string[]): string | undefined => {
    for (const key of keys) {
      const value = senderObj[key] ?? record[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
    return undefined;
  };

  return {
    sender: {
      id: String(senderId),
      name: pickStr('name', 'full_name', 'fullName', 'sender_name', 'display_name'),
      username: pickStr('username', 'user_name', 'handle', 'sender_username')?.replace(/^@/, ''),
    },
    recipient: recipientRaw
      ? {
        id: typeof recipientRaw === 'string'
          ? recipientRaw
          : String((recipientRaw as { id?: string }).id ?? ''),
      }
      : undefined,
    timestamp: typeof record.timestamp === 'number' ? record.timestamp : undefined,
    message: {
      mid: typeof mid === 'string' ? mid : undefined,
      reply_to: message.reply_to as { mid?: string } | undefined,
      text,
      is_echo: Boolean(message.is_echo ?? record.is_echo),
      quick_reply: message.quick_reply as { payload?: string } | undefined,
      attachments,
    },
    postback: record.postback as InstagramMessaging['postback'],
    reaction: record.reaction as InstagramMessaging['reaction'],
  };
}

function extract(data: unknown, key: string): unknown {
  if (!data || typeof data !== 'object') return undefined;
  return (data as Record<string, unknown>)[key];
}

function asArray<T>(value: unknown): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value as T[] : [value as T];
}

/** نگه‌داشتن بخش کوچکی از یک شناسه برای لاگ و پنل؛ خودِ شناسه محرمانه نیست ولی نیازی به نمایش کامل هم نیست. */
export function mask(value: string): string {
  const clean = (value ?? '').trim();
  if (!clean) return '';
  if (clean.length <= 8) return `${clean.slice(0, 2)}…`;
  return `${clean.slice(0, 8)}…${clean.slice(-4)}`;
}

function escapeHtml(input: string): string {
  return input.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    PENDING_PAYMENT: 'در انتظار پرداخت',
    PAID: 'پرداخت‌شده',
    PREPARING: 'در حال آماده‌سازی',
    SHIPPED: 'ارسال‌شده',
    COMPLETED: 'تکمیل‌شده',
    CANCELLED: 'لغوشده',
  };
  return labels[status] ?? status;
}
