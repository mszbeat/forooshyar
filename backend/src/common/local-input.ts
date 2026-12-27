/** Only normalize fields that represent digits. Never change passwords or identifiers. */
export function latinDigits(raw: string): string {
  return raw.replace(/[۰-۹٠-٩]/g, digit => String(digit.charCodeAt(0) % 16));
}

export function localMobile(raw: string): string | null {
  const clean = latinDigits(raw).replace(/[\s()\-\u200c-\u200f]/gu, '');
  const match = /^(?:(?:\+|00)?98)?0?(9\d{9})$/.exec(clean);
  return match ? '0' + match[1] : null;
}

export function integerInput(value: unknown): unknown {
  if (typeof value !== 'string' || value.length > 64) return value;
  const text = latinDigits(value).replace(/\s/g, '');
  // Reject malformed groups, decimals, signs without digits and exponential notation.
  if (!/^-?(?:\d+|\d{1,3}(?:[,٬]\d{3})+)$/.test(text)) return value;
  return Number(text.replace(/[,٬]/g, ''));
}
