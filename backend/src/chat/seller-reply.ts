import type { PrismaService } from '../database/prisma.service';

export type ReplyReference = { id?: string; text?: string };

export async function findSellerMessage(db: PrismaService, shopId: string, chatId: string, ref: ReplyReference) {
  const scope = { shopId, chatId, direction: 'out' };
  const select = { id: true, text: true, orderId: true, author: true } as const;
  if (ref.id) {
    const source = await db.chatMessage.findFirst({
      where: { ...scope, author: 'seller', providerMessageIds: { has: ref.id } },
      select,
    });
    if (source) return source;
    // A shared bot chat may have switched stores since the original message.
    // Never pass that private reply to the newly active store or its AI.
    if (!chatId.startsWith('ig:')) {
      const other = await db.chatMessage.findFirst({
        where: { chatId, shopId: { not: shopId }, author: 'seller', direction: 'out', providerMessageIds: { has: ref.id } },
        select: { id: true },
      });
      if (other) return 'different_shop' as const;
    }
  }
  // Old messages lack provider IDs. Match only a complete known quotation.
  // Never infer the author from a bot flag, a partial sentence or a label alone.
  const quoted = ref.text?.trim();
  if (!quoted) return null;
  const body = quoted.replace(/^💬 پاسخ فروشنده\r?\n(?:↩️ [^\n]*\r?\n)?/u, '');
  const source = await db.chatMessage.findFirst({
    where: { ...scope, text: { in: [quoted, body] } },
    orderBy: { createdAt: 'desc' },
    select: { ...select, providerMessageIds: true },
  });
  return source?.author === 'seller' && (!ref.id || !source.providerMessageIds.length) ? source : null;
}
