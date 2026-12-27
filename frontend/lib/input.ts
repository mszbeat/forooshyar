export const asciiDigits = (text: string) => text.replace(/[۰-۹٠-٩]/g, (d) => String(d.charCodeAt(0) % 16));

export function mobile(raw: string) {
  const trimmed = asciiDigits(raw).replace(/[\s()\-\u200c-\u200f]/g, '');
  const match = /^(?:(?:\+|00)?98)?0?(9\d{9})$/.exec(trimmed);
  return match ? '0' + match[1] : '';
}

export function otpDigits(raw: string) {
  return asciiDigits(raw).replace(/\s/g, '');
}
