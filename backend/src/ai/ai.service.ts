import { normalizeModelBase, openRouterBase, probeFailure, textChatModel } from './text-model';
import { Injectable, Logger } from '@nestjs/common';

/**
 * لایه‌ی مدل زبانی — **مستقل از ارائه‌دهنده**.
 *
 * چرا این‌طور نوشته شده:
 *  - پروژه به هیچ SDK خاصی گره نمی‌خورد؛ هر سرویسی که API سازگار با
 *    `POST /chat/completions` داشته باشد (OpenAI، OpenRouter، Together،
 *    vLLM محلی، یا حتی یک مدل فارسی روی سرور خودتان) با تغییر سه متغیر
 *    محیطی وصل می‌شود.
 *  - بدون کلید، بدون خطا و بدون توقف: `enabled` می‌شود `false` و موتور
 *    قاعده‌محور (`composeReply`) مثل قبل کار می‌کند. یعنی نبود مدل هرگز
 *    باعث خرابی بات نمی‌شود.
 *  - به‌طور پیش‌فرض **خاموش** است (`AI_ENABLED=true` لازم است) چون هر
 *    فراخوانی مدل هزینه و تأخیر دارد.
 *
 * متغیرهای محیطی:
 *   AI_ENABLED=true            روشن/خاموش
 *   AI_API_KEY=sk-...          کلید
 *   AI_MODEL=gpt-4o-mini       نام مدل
 *   AI_BASE_URL=https://api.openai.com/v1   (هر درگاه سازگار)
 *   AI_TIMEOUT_MS=12000        سقف زمان انتظار
 *   AI_MAX_OUTPUT_TOKENS=400
 */
@Injectable()
export class AiService {
  private readonly logger = new Logger('Ai');
  private readonly failures = { count: 0, blockedUntil: 0, route: '' };
  private syncRoute() {
    // A changed model/key must not inherit the previous model's open breaker.
    const route = [this.provider, this.model, this.apiKey].join('\0');
    if (this.failures.route !== route) Object.assign(this.failures, { route, count: 0, blockedUntil: 0 });
  }

  get enabled(): boolean {
    this.syncRoute();
    return this.flag() && Boolean(this.apiKey) && textChatModel({ id: this.model });
  }

  get model(): string {
    return (process.env.AI_MODEL ?? 'gpt-4o-mini').trim();
  }

  get provider(): string {
    return normalizeModelBase(process.env.AI_BASE_URL ?? 'https://api.openai.com/v1');
  }

  /** برای پنل: چه چیزی وصل است و آیا الان قابل استفاده است. */
  status() {
    this.syncRoute();
    const breakerOpen = Date.now() < this.failures.blockedUntil;
    return {
      enabled: this.enabled,
      ready: this.enabled && !breakerOpen,
      model: this.model,
      provider: this.provider.replace(/\/+$/, ''),
      reason: !textChatModel({id:this.model}) ? 'unsupported_text_model' : !this.flag()
        ? 'ai_disabled'
        : !this.apiKey
          ? 'missing_api_key'
          : breakerOpen
            ? 'provider_unavailable'
            : '',
    };
  }

  /**
   * یک نوبت گفتگو با مدل. هر خطا `null` برمی‌گرداند تا مسیر قاعده‌محور ادامه پیدا کند.
   * سه خطای پشت‌سرهم → مدار ۲ دقیقه باز می‌شود و بات دیگر منتظر مدل نمی‌ماند.
   */
  async complete(
    system: string,
    user: string,
    signal?: AbortSignal,
    options?: { temperature?: number; maxTokens?: number },
  ): Promise<string | null> {
    if (!this.enabled) return null;
    if (Date.now() < this.failures.blockedUntil) return null;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Number(process.env.AI_TIMEOUT_MS ?? 12000));
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });

    try {
      const response = await fetch(`${this.provider.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({
          model: this.model,
          temperature: options?.temperature ?? Number(process.env.AI_TEMPERATURE ?? 0.3),
          max_tokens: options?.maxTokens ?? Number(process.env.AI_MAX_OUTPUT_TOKENS ?? 400),
          stream:false,
          ...(openRouterBase(this.provider) ? {modalities:['text']} : {}),
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        this.logger.warn(`مدل پاسخ نداد (${response.status}): ${probeFailure(response.status, body)}`);
        this.trip();
        return null;
      }

      const data = (await response.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const text = data.choices?.[0]?.message?.content?.trim() ?? '';
      if (!text) {
        this.trip();
        return null;
      }
      this.failures.count = 0;
      return text;
    } catch (error) {
      this.logger.warn(`خطای ارتباط با مدل: ${error instanceof Error ? error.message : 'unknown'}`);
      this.trip();
      return null;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    }
  }

  /**
   * یک نوبت گفتگو با ورودی تصویری (رسید پرداخت). مثل `complete` هر خطا
   * `null` برمی‌گرداند تا فلو به بررسی دستی برگردد.
   */
  async completeVision(
    system: string,
    imageBase64: string,
    mimeType: string,
    userText: string,
    signal?: AbortSignal,
  ): Promise<string | null> {
    if (!this.enabled) return null;
    if (Date.now() < this.failures.blockedUntil) return null;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Number(process.env.AI_TIMEOUT_MS ?? 30000));
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });

    try {
      const response = await fetch(`${this.provider.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({
          model: this.model,
          temperature: 0,
          max_tokens: 600,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: system },
            {
              role: 'user',
              content: [
                { type: 'text', text: userText },
                { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
              ],
            },
          ],
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        this.logger.warn(`مدل بینایی پاسخ نداد (${response.status}): ${probeFailure(response.status, body)}`);
        this.trip();
        return null;
      }

      const data = (await response.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const text = data.choices?.[0]?.message?.content?.trim() ?? '';
      if (!text) {
        this.trip();
        return null;
      }
      this.failures.count = 0;
      return text;
    } catch (error) {
      this.logger.warn(`خطای مدل بینایی: ${error instanceof Error ? error.message : 'unknown'}`);
      this.trip();
      return null;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    }
  }

  /**
   * آزمون اتصال برای پنل ادمین.
   *
   * چرا جدا از `complete`: آن یکی هر خطا را `null` می‌کند (تا مسیر قاعده‌محور
   * ادامه پیدا کند) و برای عیب‌یابی بی‌فایده است. اینجا خطای واقعی ارائه‌دهنده،
   * کد وضعیت و زمان پاسخ برگردانده می‌شود و قطع‌کننده‌ی مدار دست نمی‌خورد.
   */
  async probe(overrides: { baseUrl?: string; model?: string; apiKey?: string } = {}): Promise<{
    ok: boolean; latencyMs: number; model: string; provider: string; sample?: string; error?: string; status?: number;
  }> {
    // مقدارهای پیش‌نویس پنل (ذخیره‌نشده) هم آزمون می‌شوند تا ادمین مجبور نباشد
    // اول ذخیره کند و بعد بفهمد مدل یا کلید اشتباه است.
    const model = (overrides.model ?? this.model).trim();
    const provider = normalizeModelBase(overrides.baseUrl ?? this.provider);
    const apiKey = (overrides.apiKey ?? (provider === this.provider ? this.apiKey : '')).trim();
    if (!textChatModel({ id: model })) return { ok: false, latencyMs: 0, model, provider, status: 400, error: 'HTTP 400: این مدل برای گفت‌وگوی متنی مناسب نیست؛ یک مدل متنی انتخاب کنید.' };
    if (!apiKey) return { ok: false, latencyMs: 0, model, provider, error: 'کلید API تنظیم نشده است.' };
    const started = Date.now();
    try {
      const response = await fetch(`${provider.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          max_tokens: 256,
          stream: false,
          ...(openRouterBase(provider) ? { modalities: ['text'] } : {}),
          messages: [
            { role: 'system', content: 'پاسخ را فقط با یک جمله‌ی کوتاه فارسی بده.' },
            { role: 'user', content: 'بگو: اتصال برقرار است.' },
          ],
        }),
        signal: AbortSignal.timeout(Number(process.env.AI_TIMEOUT_MS ?? 12000)),
      });
      const latencyMs = Date.now() - started;
      const raw = await response.text();
      if (!response.ok) {
        return { ok: false, latencyMs, model, provider, status: response.status, error: `HTTP ${response.status}: ${probeFailure(response.status, raw)}` };
      }
      const data = JSON.parse(raw) as { error?: { code?: number; message?: string }; choices?: { message?: { content?: string }; finish_reason?: string }[] };
      if (data.error) {
        const status = Number(data.error.code) || 502;
        return {ok:false, latencyMs, model, provider, status, error: `HTTP ${status}: ${probeFailure(status, raw)}`};
      }
      const sample = typeof data.choices?.[0]?.message?.content === 'string' ? data.choices[0].message.content.trim() : '';
      return { ok: Boolean(sample), latencyMs, model, provider, sample, ...(sample ? {} : { error: 'مدل پاسخ متنی برنگرداند. ممکن است مدل استدلالی به بودجه بیشتری نیاز داشته باشد؛ مدل گفت‌وگویی دیگری را امتحان کنید.' }) };
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - started, model, provider, error: error instanceof Error && /Timeout|Abort/.test(error.name) ? 'زمان انتظار برای مدل تمام شد.' : 'ارتباط با درگاه برقرار نشد یا پاسخ نامعتبر بود.' };
    }
  }

  private trip() {
    this.failures.count += 1;
    if (this.failures.count >= 3) {
      this.failures.blockedUntil = Date.now() + 120_000;
      this.failures.count = 0;
      this.logger.warn('مدار مدل تا ۲ دقیقه باز شد؛ پاسخ‌دهی قاعده‌محور ادامه دارد.');
    }
  }

  private flag(): boolean {
    return /^(1|true|yes|on)$/i.test((process.env.AI_ENABLED ?? '').trim());
  }

  private get apiKey(): string {
    return (process.env.AI_API_KEY ?? '').trim();
  }
}
