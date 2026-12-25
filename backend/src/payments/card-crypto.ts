/**
 * رمزنگاری شماره کارت (AES-256-GCM).
 *
 * شماره کارت داده‌ی حساس است: هرگز plaintext در DB/لاگ نمی‌نشیند.
 * کلید از `CARD_ENCRYPTION_KEY` (base64 از ۳۲ بایت) می‌آید؛ اگر ست نشده
 * باشد، در محیط توسعه از کلید ثابتِ ناامن استفاده می‌شود و هشدار داده
 * می‌شود (در production باید حتماً ست شود — config.ts هم در استارتاپ
 * اعتبارسنجی می‌کند).
 *
 * قالب ذخیره‌سازی: `v1.<iv>.<tag>.<ciphertext>` — پیشوند نسخه برای
 * چرخش کلید در آینده (کلید جدید با v2 ذخیره می‌شود، قدیمی‌ها با همان
 * نسخه‌ی خودشان خوانده می‌شوند).
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const DEV_KEY = Buffer.alloc(32, 0x2a);
const KEY_VERSION = 'v1';

function key(): Buffer {
  const raw = (process.env.CARD_ENCRYPTION_KEY ?? '').trim();
  if (!raw) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('CARD_ENCRYPTION_KEY must be set in production');
    }
    return DEV_KEY;
  }
  const decoded = Buffer.from(raw, 'base64');
  if (decoded.length !== 32) {
    throw new Error('CARD_ENCRYPTION_KEY must be base64 of 32 bytes');
  }
  return decoded;
}

export function encryptCard(cardNumber: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const ciphertext = Buffer.concat([cipher.update(cardNumber, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [KEY_VERSION, iv.toString('base64'), tag.toString('base64'), ciphertext.toString('base64')].join('.');
}

export function decryptCard(payload: string): string {
  const parts = payload.split('.');
  // قالب قدیمی بدون نسخه: iv.tag.ciphertext
  const [version, ivB64, tagB64, dataB64] = parts.length === 4
    ? parts
    : ['v0', parts[0], parts[1], parts[2]];
  if (version !== 'v0' && version !== KEY_VERSION) {
    throw new Error(`Unsupported card encryption version: ${version}`);
  }
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

/**
 * هش یک‌طرفه‌ی شماره کارت برای تشخیص تکراری (بدون ذخیره‌ی plaintext).
 * با کلید JWT ترکیب می‌شود تا هش بدون کلید قابل برگشت نباشد.
 */
export function hashCard(cardNumber: string): string {
  return createHash('sha256').update(`${process.env.JWT_SECRET ?? 'forooshyar'}:${cardNumber}`).digest('hex');
}

export function maskCard(cardNumber: string): string {
  const digits = normalizeCardNumber(cardNumber).replace(/\D/g, '');
  return `**** **** **** ${digits.slice(-4)}`;
}

/** Accept pasted Persian/Arabic digits and common grouping separators, not arbitrary junk. */
export function normalizeCardNumber(raw: string): string {
  return raw.replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632))
    .replace(/[\s\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069\-‐‑–]/g, '');
}

/** اعتبارسنجی شماره کارت: ۱۶ رقم + Luhn. */
export function isValidCardNumber(raw: string): boolean {
  const digits = normalizeCardNumber(raw);
  if (!/^\d{16}$/.test(digits) || /^(\d)\1{15}$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}
