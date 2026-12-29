import { AssistantService } from '../assistant/assistant.service';
import { measure } from '../channels/webhook-timing';
import type { PrismaService } from '../database/prisma.service';
import { isTextReceipt, photoPrompt } from '../orders/checkout';
import { buildFacts, buildUserPrompt, guardAnswer, type AiMessage } from './context';
import { guardPolish } from './polish';
import type { UnderstandInput, UnderstandResult } from './understand';

type Input = UnderstandInput & {
  db: PrismaService;
  shopId: string;
  chatId?: string;
  limitExceeded?: () => Promise<boolean>;
};

const plain = (value: string) => value.replace(/<\/?(?:b|i|code)>/gi, '').trim();
const normalize = (value: string) => plain(value).replace(/[\s\u200c!؟.،]+/gu, '');
export const handoffConfirmation =
  'درخواستتون برای بررسی به همکارانم ارجاع شد و از همین‌جا با شما در ارتباط خواهند بود.';

async function historyFor({ db, shopId, chatId }: Input): Promise<AiMessage[]> {
  if (!chatId) return [];
  const rows = await db.chatMessage.findMany({
    // A reply addressed to the seller is private, even on subsequent turns.
    where: { shopId, chatId, orderId: null, replyToId: null, NOT: { text: { startsWith: '[button] ' } } },
    orderBy: { createdAt: 'desc' },
    take: 8,
    select: { direction: true, text: true },
  });
  return rows
    .reverse()
    .filter((row) => !isTextReceipt(row.text))
    .map((row) => ({
      direction: row.direction === 'in' ? 'in' : 'out',
      text: row.text.slice(0, 600),
    }));
}

// One bounded generation with the actual seller instructions. Keep inventory,
// checkout actions and human escalation under application control.
export async function shopReply(input: Input): Promise<UnderstandResult> {
  const { db, shopId, chatId, shop, rule, products, text, ai } = input;
  const fallback: UnderstandResult = { ...rule, source: 'rules' };
  if (isTextReceipt(text))
    return { kind: 'answer', source: 'rules', text: photoPrompt, reason: 'receipt_photo_required' };
  if (!ai.enabled || rule.kind === 'order' || rule.reason === 'human_request') return fallback;
  const rubika = chatId?.startsWith('rubika:');
  const budget = Number(rubika ? process.env.RUBIKA_AI_REPLY_BUDGET_MS : process.env.AI_REPLY_BUDGET_MS);
  const controller = new AbortController();
  const work = async (): Promise<UnderstandResult> => {
    const [blocked, instructions, faq, history] = await Promise.all([
      input.limitExceeded?.() ?? false,
      AssistantService.instructions(db, shopId, shop.name),
      db.knowledgeItem.findMany({
        where: { shopId, active: true },
        orderBy: { updatedAt: 'desc' },
        take: 40,
        select: { question: true, answer: true, keywords: true },
      }),
      input.history ?? historyFor(input),
    ]);
    if (blocked || controller.signal.aborted) return fallback;
    const previous = history.filter((m) => m.direction === 'out').map((m) => normalize(m.text));
    const repeated = (value: string) => previous.includes(normalize(value));
    const structured = Boolean(
      rule.pageInfo ||
      rule.listQuery ||
      rule.buttons?.some((row) => row.some((b) => /^(ord|watch|p):/.test(b.data ?? ''))),
    );
    const relevant = faq
      .map((item) => ({
        ...item,
        score: [item.question, ...item.keywords.split(/[,،]/)].filter(
          (word) => word.trim() && text.includes(word.trim()),
        ).length,
      }))
      .sort((a, b) => b.score - a.score)
      .map((row) => row.question + ' — ' + row.answer)
      .join('\n')
      .slice(0, 4000);
    const facts = buildFacts({ shop, products }).facts + '\n' + relevant;
    const prompt =
      buildUserPrompt(text, facts, history) +
      (structured ? '\nاین جزئیات انتخاب و اعداد را دقیق حفظ کن:\n' + plain(rule.text) : '');
    const system =
      instructions +
      '\n' +
      [
        'لحن انتخابی فروشگاه: ' + (shop.tone || 'محترمانه'),
        'پاسخ‌های قبلی را تکرار نکن. فقط متن ساده بفرست. گزینه‌های تعاملی جداگانه اضافه می‌شوند.',
        'هرگز ادعای ثبت سفارش، تأیید پرداخت یا انجام ارجاع نکن. این کارها فقط در سامانه انجام می‌شوند.',
        'اگر ارجاع طبق دستورالعمل ضروری است، فقط insufficient_information را برگردان.',
      ].join('\n');
    const raw = await measure('ai', () =>
      ai.complete(system, prompt, controller.signal, { temperature: 0.35, maxTokens: 500 }),
    );
    if (!raw) return fallback;
    if (raw.trim() === 'insufficient_information')
      return {
        kind: 'handoff',
        source: 'ai_answer',
        reason: 'ai_handoff',
        text: shop.handoffMessage || 'این مورد به بررسی فروشنده نیاز دارد.',
      };
    let answer = raw
      .trim()
      .replace(/\*\*/g, '')
      .replace(/^#+\s*/gm, '');
    const greeting = /^(?:سلام|درود)(?:[!،.؛\s]+|$)/u;
    if (!greeting.test(text.trim()) || history.some((row) => row.direction === 'out' && greeting.test(row.text))) {
      answer = answer.replace(greeting, '').trim();
    }
    if (
      !guardAnswer(answer, facts).ok ||
      !/[آ-ی]/.test(answer) ||
      /<[^>]+>|insufficient_information|سفارش.{0,30}ثبت شد|پرداخت.{0,20}تأیید شد|ارجاع شد/.test(answer) ||
      (answer.match(/https?:\/\/[^\s]+/g) ?? []).some((link) => !facts.includes(link)) ||
      (structured && !guardPolish(plain(rule.text), answer).ok)
    )
      return fallback;
    if (repeated(answer)) {
      if (!repeated(rule.text) || structured) return fallback;
      const alternatives = [
        'برای توضیح بیشتر، کدام بخش برایتان مهم‌تر است؟',
        'برای بررسی دقیق‌تر می‌توانید با فروشنده صحبت کنید.',
        'اطلاعات بیشتری در این مورد ثبت نشده است.',
      ];
      return {
        kind: 'answer',
        source: 'rules',
        reason: 'repeat',
        text: alternatives.find((line) => !repeated(line)) ?? alternatives[0],
        ...(chatId && !chatId.startsWith('ig:')
          ? { buttons: [[{ text: 'صحبت با فروشنده', data: 'menu:human' }]] }
          : {}),
      };
    }
    const useButtons = structured || rule.kind === 'answer';
    return {
      kind: structured ? rule.kind : 'answer',
      reason: 'ai_answer',
      source: 'ai_answer',
      ai: { model: ai.model },
      text: answer,
      ...(useButtons ? { buttons: rule.buttons, listQuery: rule.listQuery, pageInfo: rule.pageInfo } : {}),
    };
  };
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work().catch(() => fallback),
      new Promise<UnderstandResult>((resolve) => {
        timer = setTimeout(
          () => {
            controller.abort();
            resolve(fallback);
          },
          budget > 0 ? budget : rubika ? 3500 : 4000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
