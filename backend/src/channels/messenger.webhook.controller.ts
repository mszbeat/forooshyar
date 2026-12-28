import { routedConversation, timeRubika } from './webhook-timing';
import type { TelegramConversation } from '@prisma/client';
import { Body, Controller, HttpCode, Logger, Param, Post } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { PrismaService } from '../database/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { TelegramService } from '../telegram/telegram.service';
import {
  BaleAdapter,
  RubikaAdapter,
  extractShopCode,
  extractButtonClick,
  verifyWebhookSecret,
  type IncomingMessage,
} from './channel-adapters';

/**
 * webhook بات‌های مشترک بله و روبیکا.
 *
 * چرا بات مشترک: یک بات برای همه‌ی فروشگاه‌ها (مثل تلگرام). توکن و سکرت فقط
 * از env یا پنل ادمین می‌آیند (`BALE_BOT_TOKEN`/`RUBIKA_BOT_TOKEN` و سکرت‌های
 * متناظر) و فروشنده هرگز توکن خودش را وارد نمی‌کند. مسیریابی به فروشگاه با
 * کد لینک انجام می‌شود: مشتری از لینک فروشگاه وارد می‌شود و اولین پیامش
 * `/start <code>` است (همان الگوی تلگرام).
 *
 * امنیت مثل تلگرام است: مسیر شامل سکرت است و با مقایسه‌ی زمان‌ثابت بررسی
 * می‌شود؛ همیشه ۲۰۰ برمی‌گردانیم تا ارائه‌دهنده همان update را دوباره
 * نفرستد. هیچ AuthGuardای اینجا نیست چون ارائه‌دهنده توکن ما را ندارد.
 *
 * تمام پاسخ‌گویی، کاتالوگ، دکمه‌های انتخابی و فلو سفارش از موتور مشترک بات
 * استفاده می‌کند؛ انتقال پیام و کلیک دکمه به آداپتور بومی هر پلتفرم انجام می‌شود.
 */
@Controller()
@SkipThrottle()
export class MessengerWebhookController {
  private readonly logger = new Logger('MessengerWebhook');
  /** حذف تکراری update_id در حافظه (۱۰ دقیقه)؛ webhook بی‌حالت است. */
  private readonly seenUpdates = new Map<string, number>();

  constructor(
    private readonly db: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly telegram: TelegramService,
  ) {}

  @Post('bale/webhook/:secret')
  @HttpCode(200)
  async bale(@Param('secret') secret: string, @Body() update: unknown) {
    return this.handle('BALE', secret, update);
  }

  @Post('rubika/webhook/:secret')
  @HttpCode(200)
  async rubika(@Param('secret') secret: string, @Body() update: unknown) {
    return this.handle('RUBIKA', secret, update);
  }

  /** Rubika inline keypad clicks arrive on the separate ReceiveInlineMessage endpoint. */
  @Post('rubika/inline-webhook/:secret')
  @HttpCode(200)
  async rubikaInline(@Param('secret') secret: string, @Body() update: unknown) {
    return this.handle('RUBIKA', secret, update);
  }

  private async handle(platform: 'BALE' | 'RUBIKA', secret: string, update: unknown) {
    const expected = (process.env[platform === 'BALE' ? 'BALE_WEBHOOK_SECRET' : 'RUBIKA_WEBHOOK_SECRET'] ?? '').trim();
    if (!verifyWebhookSecret(expected, secret)) {
      // ۲۰۰ بی‌جزئیات؛ در لاگ هم چیزی از سکرت نمی‌نویسیم.
      return { ok: false, error: 'unauthorized' };
    }

    const click = extractButtonClick(platform, update);
    const message = platform === 'BALE' ? BaleAdapter.normalize(update) : RubikaAdapter.normalize(update);
    if (!message && !click) return { ok: true };

    const dispatch = async () => {
      if (click) {
        const synthetic: IncomingMessage = {
          platform, chatId: click.chatId, text: '', senderName: '', senderUsername: '',
          updateId: click.updateId, hasPhoto: false,
        };
        await this.route(synthetic, click.data, click.messageId, click.callbackId);
      } else if (message) await this.route(message);
    };
    try {
      if (platform === 'RUBIKA') {
        await timeRubika(click ? 'button' : message?.hasPhoto ? 'photo' : 'text', dispatch, event => this.logger.log(event));
      } else await dispatch();
    } catch (error) {
      this.logger.error('Messenger update failed: ' + platform + ' ' + (error instanceof Error ? error.name : 'unknown'));
    }
    return { ok: true };
  }

  private async route(message: IncomingMessage, buttonData?: string, messageId?: string, callbackId?: string) {
    // حذف تکراری: ارائه‌دهنده ممکن است همان update را دوباره بفرستد.
    // An inline message ID belongs to the menu, not to an individual tap.
    const delivery = message.updateId ?? (!buttonData && message.messageId
      ? 'message:' + message.chatId + ':' + message.messageId : undefined);
    if (delivery) {
      const key = message.platform + ':' + delivery;
      const now = Date.now();
      for (const [seenKey, at] of this.seenUpdates) {
        if (now - at > 10 * 60 * 1000) this.seenUpdates.delete(seenKey);
      }
      if (this.seenUpdates.has(key)) return;
      this.seenUpdates.set(key, now);
      if (this.seenUpdates.size > 5000) {
        const oldest = this.seenUpdates.keys().next().value;
        if (oldest) this.seenUpdates.delete(oldest);
      }
    }

    const adapter = message.platform === 'BALE'
      ? new BaleAdapter((process.env.BALE_BOT_TOKEN ?? '').trim())
      : new RubikaAdapter((process.env.RUBIKA_BOT_TOKEN ?? '').trim());

    // chatId با پیشوند پلتفرم ذخیره می‌شود تا با تلگرام/اینستاگرام قاطی نشود.
    const chatId = `${message.platform === 'BALE' ? 'bale' : 'rubika'}:${message.chatId}`;

    if (callbackId && adapter instanceof BaleAdapter) await adapter.acknowledge(callbackId);
    // Shared service: NEVER guess a tenant when multiple shops are connected.
    // A single eligible shop may be bound directly; otherwise require the
    // explicit referral or the customer's most recent eligible conversation.
    const connectedShop = { is: { active: true, channelConnections: { some: { platform: message.platform, status: 'CONNECTED' as const } } } };
    const explicit = message.startCode || (!message.reply ? extractShopCode(message.text) : '');
    const bare = !message.reply && !buttonData && /^[a-z2-9]{8}$/i.test(message.text.trim()) ? message.text.trim() : '';
    let code = explicit || '';
    let shopId = '';
    if (explicit || bare) {
      const channel = await this.db.channel.findFirst({
        where: { code: explicit || bare, shop:connectedShop },
        select: { shopId:true,code:true },
      });
      if (channel) { shopId=channel.shopId; code=channel.code; }
      else if (explicit) {
        await adapter.send({chatId:message.chatId,text:'این لینک فروشگاه معتبر نیست یا کانال غیرفعال شده است. لطفاً لینک تازه را از همان فروشگاه بگیرید.'});
        return;
      }
    }
    let existing: TelegramConversation | null = null;
    if (!shopId) {
      existing = await this.db.telegramConversation.findFirst({
        where: { chatId, shop:connectedShop },
        orderBy: {lastSeenAt:'desc'},
      });
      if (existing) {
        shopId = existing.shopId;
        if (message.started || /^\/?start\b/i.test(message.text)) {
          code = (await this.db.channel.findFirst({ where:{shopId}, select:{code:true} }))?.code ?? '';
        }
      }
    }
    if (!shopId && !buttonData) {
      const candidates=await this.db.channel.findMany({where:{shop:connectedShop},select:{shopId:true,code:true},take:2});
      if(candidates.length===1){shopId=candidates[0].shopId;code=candidates[0].code;}
    }
    if (!shopId) {
      await adapter.send({
        chatId: message.chatId,
        text: 'سلام، خوش آمدید! برای اینکه به فروشگاه درست وصل شوید، لطفاً لینک اختصاصی را باز کنید. اگر لینک کد را منتقل نکرد، کد اختصاصی فروشگاه را از فروشنده بگیرید و همین‌جا بفرستید.',
      });
      return;
    }

    const profileChanged = (message.senderUsername && message.senderUsername !== existing?.username)
      || (message.senderName && message.senderName !== existing?.firstName);
    const conversation = existing && !profileChanged ? existing : await this.db.telegramConversation.upsert({
      where: { shopId_chatId: { shopId, chatId } },
      create: {
        shopId,
        chatId,
        username: message.senderUsername,
        firstName: message.senderName,
      },
      update: {
        username: message.senderUsername || undefined,
        firstName: message.senderName || undefined,
        lastSeenAt: new Date(),
      },
    });

    await routedConversation.run(conversation, async () => {
      if (message.reply && await this.telegram.routeSellerReply(conversation, message.reply, message.text)) return;
      if (message.hasPhoto) {
        if (!message.photoFileId) return this.telegram.handleMessengerPhotoError(chatId);
        const image = await adapter.downloadPhoto(message.photoFileId).catch(() => null);
        if (!image) return this.telegram.handleMessengerPhotoError(chatId);
        await this.telegram.handleMessengerPhoto(chatId, image);
        return;
      }

      if (buttonData) {
        await this.telegram.handleMessengerCallback(chatId, buttonData, messageId);
        return;
      }

      if (code && (/^\/?start\b/i.test(message.text) || message.started || message.startCode || bare === code)) {
        await this.telegram.handleMessengerStart(chatId, code, message.senderName, message.senderUsername);
      } else if (message.messageId) {
        await this.telegram.handleMessengerText(chatId, message.text, message.messageId);
      } else {
        await this.telegram.handleMessengerText(chatId, message.text);
      }
    });
  }
}
