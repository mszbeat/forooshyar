import { AsyncLocalStorage } from 'node:async_hooks';
import type { TelegramConversation } from '@prisma/client';

// Bound only for the lifetime of a single provider update. No payloads,
// identifiers or secrets are part of the timing report. Timings can overlap.
export const routedConversation = new AsyncLocalStorage<TelegramConversation>();
type Stage = 'db' | 'ai' | 'api';
const timings = new AsyncLocalStorage<Record<Stage, { calls: number; ms: number }>>();
export async function measure<T>(stage: Stage, work: () => Promise<T>): Promise<T> {
  const meter = timings.getStore()?.[stage];
  if (!meter) return work();
  const start = performance.now();
  meter.calls++;
  try {
    return await work();
  } finally {
    meter.ms += Math.round(performance.now() - start);
  }
}

export async function timeRubika<T>(kind: string, work: () => Promise<T>, log: (event: string) => void) {
  const data = { db: { calls: 0, ms: 0 }, ai: { calls: 0, ms: 0 }, api: { calls: 0, ms: 0 } };
  const start = performance.now();
  try {
    return await timings.run(data, work);
  } finally {
    const totalMs = Math.round(performance.now() - start);
    if (totalMs >= 1500 || process.env.RUBIKA_TIMINGS === '1') {
      log(JSON.stringify({ event: 'rubika.webhook', kind, totalMs, ...data }));
    }
  }
}
