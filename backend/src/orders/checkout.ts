import type { BotButton } from '../telegram/brain';

export const photoPrompt = 'لطفاً عکس واضح رسید را همین‌جا بفرستید. متن تراکنش قابل بررسی نیست.';

// A pasted bank notification is sensitive even if the customer skipped the
// receipt button. Never put it in a seller thread or an LLM prompt.
export function isTextReceipt(text: string) {
  const clean = text.replace(/[\u200c\s]+/g, ' ');
  return (
    /(?:تراکنش موفق|انتقال وجه|واریز موفق|کارت مقصد|رسید (?:واریز|انتقال|پرداخت)|شماره (?:مرجع|ارجاع|پیگیری))/.test(
      clean,
    ) && /[۰-۹٠-٩0-9]{3}/.test(clean)
  );
}

export function invoiceButtons(
  chatId: string,
  order: { id: string; total: number },
  methods: { id: string; cardNumber: string; version: number }[],
): BotButton[][] {
  const native = !chatId.startsWith('rubika:') && !chatId.startsWith('ig:');
  const copy = (text: string, value: string, action: string) =>
    native ? { text: 'کپی ' + text, copyText: value } : { text: text + ' برای کپی', data: action };
  const cards = methods.map((method) =>
    copy(
      'شماره کارت' + (methods.length > 1 ? ' · ' + method.cardNumber.slice(-4) : ''),
      method.cardNumber,
      'pay:card:' + order.id + ':' + method.id + ':' + method.version,
    ),
  );
  const amount = copy('مبلغ', String(order.total), 'pay:amount:' + order.id);
  return [
    [{ text: 'ارسال رسید', data: 'pay:receipt:' + order.id }],
    ...(cards.length === 1 ? [[amount, cards[0]]] : [[amount], ...cards.map((card) => [card])]),
  ];
}
