import type { OrderItem } from '@prisma/client';

type Line = Pick<OrderItem, 'title' | 'spec' | 'quantity'>;
export const itemSummarySelect = { select: { title: true, spec: true, quantity: true } } as const;

/** Use the purchased snapshot, even after catalog changes or archival. */
export function orderItems(items: Line[] = [], encode: (s: string) => string = s => s): string {
  return items.map(item => {
    const details = item.spec?.trim();
    return `• ${encode(item.title)} · ${item.quantity.toLocaleString('fa-IR')} عدد${details ? ' · ' + encode(details) : ''}`;
  }).join('\n');
}

/** Keep buttons short. The complete lines appear in the text above them. */
export function receiptChoice(order: { code: string; items: Line[] }): string {
  const title = order.items?.[0]?.title;
  if (!title) return order.code;
  const short = title.length > 22 ? title.slice(0, 21) + '…' : title;
  return short + (order.items.length > 1 ? ' و …' : '') + ' · ' + order.code;
}
