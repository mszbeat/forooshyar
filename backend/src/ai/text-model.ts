/** Only synchronous text-in/text-out chat models belong in the sales assistant. */
export type ModelMetadata = {
  id?: string; name?: string; architecture?: { input_modalities?: string[]; output_modalities?: string[]; modality?: string };
  pricing?: Record<string, string>; supported_parameters?: string[];
};
export function textChatModel(entry: ModelMetadata): boolean {
  const id = entry.id ?? '';
  if (!id || /(?:embed|whisper|(?:^|[-_/:])tts(?:$|[-_/:])|dall-e|moderation|rerank|lyria|sora|veo|imagen|(?:^|[-_/:])(?:image|audio|speech|transcription)(?:$|[-_/:])|:batch$|:embedding$)/i.test(id)) return false;
  const a = entry.architecture;
  if (a?.input_modalities?.length && !a.input_modalities.includes('text')) return false;
  if (a?.output_modalities?.length && !a.output_modalities.includes('text')) return false;
  // Some OpenRouter multimodal endpoints require additional output modalities.
  if (a?.output_modalities?.length && a.output_modalities.some(m => m !== 'text')) return false;
  if (a?.modality?.includes('->') && a.modality.split('->')[1].trim() !== 'text') return false;
  return true;
}
export function normalizeModelBase(url: string): string {
  return url.trim().replace(/\/+$/, '').replace(/\/(?:chat\/completions|models)$/, '');
}
export function openRouterBase(url: string): boolean {
  try { return new URL(url).hostname === 'openrouter.ai'; } catch { return false; }
}
export function probeFailure(status: number, raw = ''): string {
  let message = '';
  try { const data = JSON.parse(raw); message = String(data?.error?.message ?? ''); } catch { /* never expose raw provider/account data */ }
  if (/modalit|audio|image generation|speech/i.test(message)) return 'این مدل برای پاسخ متنی بات مناسب نیست؛ مدل گفت‌وگویی متنی را انتخاب کنید.';
  if (status === 401 || status === 403) return 'کلید API معتبر نیست یا حساب اجازهٔ استفاده از این مدل را ندارد. کلید و مجوزها را بررسی کنید.';
  if (status === 402) return 'اعتبار حساب ارائه‌دهنده کافی نیست؛ مدل رایگان یا شارژ حساب را بررسی کنید.';
  if (status === 404) return 'این مدل یا مسیر اجرای آن در ارائه‌دهنده در دسترس نیست. فهرست را تازه‌سازی کنید و مدل گفت‌وگویی دیگری را آزمون کنید.';
  if (status === 429) return 'سهمیه یا محدودیت درخواست مدل پر شده است؛ کمی صبر کنید یا یک مدل مجاز دیگر را انتخاب کنید.';
  if (status >= 500) return 'سرویس ارائه‌دهنده موقتاً در دسترس نیست. دوباره تلاش کنید.';
  if (status === 400) return 'درخواست متنی توسط مدل پذیرفته نشد. سازگاری مدل و تنظیمات ارائه‌دهنده را بررسی کنید.';
  return 'درخواست ارتباط با مدل ناموفق بود. آدرس و تنظیمات ارائه‌دهنده را بررسی کنید.';
}
