import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Response } from 'express';
import { SubscriptionsController } from '../src/subscriptions/subscriptions.controller';
import { subscriptionReturnUrl } from '../src/subscriptions/return-url';
import { SubscriptionsService } from '../src/subscriptions/subscriptions.service';

describe('trial و اشتراک فروشگاه', () => {
  it('trial شش‌روزه را تا زمان پایان فعال می‌شناسد', async () => {
    const db = { shop: { findUniqueOrThrow: async () => ({ trialStartedAt: new Date(), trialEndsAt: new Date(Date.now() + 60_000) }) }, subscription: { findFirst: async () => null }, subscriptionPlan: { findMany: async () => [] } };
    const service = new SubscriptionsService(db as never, { record: () => undefined } as never);
    const state = await service.status('shop-id');
    assert.equal(state.active, true); assert.equal(state.mode, 'trial');
  });
  it('بعد از پایان trial اتصال تازه را منع می‌کند و وضعیت را expired می‌دهد', async () => {
    const db = { shop: { findUniqueOrThrow: async () => ({ trialStartedAt: new Date(Date.now() - 8 * 86400000), trialEndsAt: new Date(Date.now() - 2 * 86400000) }) }, subscription: { findFirst: async () => null }, subscriptionPlan: { findMany: async () => [] } };
    const service = new SubscriptionsService(db as never, { record: () => undefined } as never);
    const state = await service.status('shop-id'); assert.equal(state.active, false); assert.equal(state.mode, 'expired');
    await assert.rejects(service.assertCanConnect('shop-id'), /دورهٔ آزمایشی تمام شده/u);
  });
  it('مدت بیشتر از ۱۸ ماه را پیش از هر درخواست به درگاه رد می‌کند', async () => {
    const service = new SubscriptionsService({} as never, {} as never);
    await assert.rejects(service.checkout('shop', 'plan', 19, 'https://api.example'), /بین ۱ تا ۱۸/u);
  });
});


describe('subscription return URL', () => {
  const api = 'https://forooshyar.onrender.com';
  const app = 'https://forooshyar-lac.vercel.app';
  const env = { PUBLIC_API_URL: api, NODE_ENV: 'production' };
  it('lands on Vercel if FRONTEND_URL is absent, malformed or points back to the API', () => {
    for (const FRONTEND_URL of [undefined, '', '   ', '/app', api + '/', 'http://localhost:3000']) {
      assert.equal(subscriptionReturnUrl(true, { ...env, FRONTEND_URL }), app + '/app/settings?subscription=success');
    }
  });
  it('uses configured shop origin for both outcomes', () => {
    for (const ok of [true,false]) {
      assert.equal(subscriptionReturnUrl(ok, { ...env, FRONTEND_URL: ' https://panel.example.com/// ' }),
        'https://panel.example.com/app/settings?subscription=' + (ok ? 'success' : 'failed'));
    }
  });
  it('supports a single configured CORS origin or local Next.js', () => {
    assert.equal(subscriptionReturnUrl(false, {...env, CORS_ORIGINS: '*, https://shop.example.com,' + api}),
      'https://shop.example.com/app/settings?subscription=failed');
    assert.equal(subscriptionReturnUrl(true,{}), 'http://localhost:3000/app/settings?subscription=success');
  });

  it('preserves the API prefix on both sandbox buttons and returns to the panel via HTTP 303', async () => {
    const authority = 'sbx_' + 'a'.repeat(24);
    const controller = new SubscriptionsController({
      sandboxSummary: async () => ({ planName: 'Pro', amount: 640000, months: 3, extraInstagram: 0 }),
      confirmSandbox: async (id: string, ok: boolean) => {
        assert.equal(id, authority);
        return { ok };
      },
      callback: async (_id: string, status: string) => ({ ok: status === 'OK' }),
    } as unknown as SubscriptionsService);
    let html = '';
    const response = {
      type: () => response,
      send: (page: string) => { html = page; },
      setHeader: (name: string, value: string) => {
        assert.equal(name, 'Cache-Control');
        assert.equal(value, 'no-store');
      },
      redirect: (status: number, destination: string) => ({ status, destination }),
    } as unknown as Response;
    await controller.sandbox(authority, response);
    const links = Array.from(html.matchAll(/href="([^"]+\/confirm\?ok=[01])"/g), match => match[1]);
    assert.equal(links.length, 2);
    for (const prefix of ['', '/api']) {
      const path = prefix + '/subscriptions/sandbox/' + authority;
      for (const [index, link] of links.entries()) {
        const url = new URL(link, api + path);
        assert.equal(url.pathname, path + '/confirm');
        const flag = index === 0 ? '1' : '0';
        assert.equal(url.searchParams.get('ok'), flag);
        const expected = { status: 303, destination: subscriptionReturnUrl(index === 0) };
        assert.deepEqual(await controller.sandboxConfirm(authority, flag, response), expected);
        assert.deepEqual(await controller.callback('gateway', index === 0 ? 'OK' : 'NOK', response), expected);
      }
    }
  });
  it('keeps other payment providers out of sandbox confirmation', async () => {
    const service = new SubscriptionsService({} as never, {} as never);
    assert.equal(await service.sandboxSummary('gateway'), null);
    assert.equal((await service.confirmSandbox('gateway', true)).ok, false);
  });
});
