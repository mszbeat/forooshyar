import { expect, test } from '@playwright/test';

test('seller can start preparation, ship and complete an order', async ({ page }) => {
  const order = {
    id: 'paid', code: 'FY-TEST', status: 'PAID', createdAt: new Date().toISOString(),
    total: 13000, subtotal: 12000, shippingCost: 1000, discount: 0,
    customerName: 'نام نمونه', customerPhone: '', address: 'تهران',
    items: [{ id: 'one', title: 'کتاب', price: 12000, quantity: 1 }],
  };
  const transitions: string[] = [];
  await page.addInitScript(() => localStorage.setItem('forooshyar.token', 'test-only'));
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/orders/paid/status') {
      expect(route.request().method()).toBe('POST');
      order.status = route.request().postDataJSON().status;
      transitions.push(order.status);
      return route.fulfill({ json: order, status: 201 });
    }
    const fixtures: Record<string, unknown> = {
      '/api/shop': { id: 'shop', name: 'فروشگاه آزمایشی' },
      '/api/orders': [order],
      '/api/orders/summary': { paidLast24h: 1, revenueLast24h: order.total },
      '/api/receipts/review-queue': [],
    };
    return route.fulfill({ json: fixtures[path] ?? { items: [], unread: 0, total: 0 } });
  });
  await page.goto('/app/orders');
  const row = page.locator('#order-paid');
  await row.getByRole('button', { name: 'شروع آماده‌سازی' }).click();
  await expect(row.locator('.badge')).toHaveText('در حال آماده‌سازی');
  await expect(page.getByRole('tab', { name: /در حال آماده‌سازی.*۱/ })).toBeVisible();
  expect(await row.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await row.getByRole('button', { name: 'جزئیات' }).click();
  const modal = page.locator('body > .overlay');
  await modal.getByRole('button', { name: 'ارسال شد', exact: true }).click();
  await expect(modal.getByRole('button', { name: 'لغو سفارش' })).toHaveCount(0);
  await modal.getByRole('button', { name: 'تحویل شد', exact: true }).click();
  await expect(row.locator('.badge')).toHaveText('تحویل‌شده');
  expect(transitions).toEqual(['PREPARING', 'SHIPPED', 'COMPLETED']);
});

test('long migration names and probe results stay inside the database card', async ({ page, isMobile }) => {
  const name = '20261227120000_support_inbox_indexes';
  const database = { latencyMs: 9, size: '16 MB', version: 'PostgreSQL 17.12', tables: 41, migrations: [{ name }] };
  const fixtures: Record<string, unknown> = {
    '/api/admin/auth/me': { id: 'admin', name: 'مدیر', email: 'admin@example.invalid' },
    '/api/admin/overview': {
      counts: { shops: 1, users: 1, products: 1, variants: 1, orders: 0, messages: 0, conversations: 0, waiting: 0 },
      services: { ai: { provider: 'test' }, telegram: { baseUrl: 'test' }, cache: {}, payment: {}, database },
      runtime: { uptimeSec: 60, memoryMb: 10 },
      recentShops: [], recentAudit: [], restartRequired: [], ordersByStatus: [],
    },
    '/api/admin/diagnostics/database': { ok: true, version: database.version, latencyMs: 8, products: 2 },
  };
  await page.addInitScript(() => localStorage.setItem('forooshyar.admin', 'test-only'));
  await page.route('**/api/**', route =>
    route.fulfill({ json: fixtures[new URL(route.request().url()).pathname] ?? { items: [], total: 0 } }));
  await page.goto('/admin');
  const card = page.locator('.service-card').filter({ hasText: 'آخرین مهاجرت' });
  await card.getByRole('button', { name: 'تست اتصال' }).click();
  await expect(card.getByRole('status')).toContainText('اتصال برقرار است');
  await expect(card.locator('.service-meta-row').last().locator('.ltr')).toHaveText(name);
  for (const width of isMobile ? [320, 345, 360, 375, 412] : [1280, 960]) {
    await page.setViewportSize({ width, height: 800 });
    const violations = await card.evaluate(el => {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const left = box.left + parseFloat(style.paddingLeft);
      const right = box.right - parseFloat(style.paddingRight);
      return [...el.querySelectorAll('.adm-pipe, .service-meta-row span, .service-actions, .probe-result, .probe-result-row .v')]
        .filter(node => {
          const rect = node.getBoundingClientRect();
          return rect.left < left - 1 || rect.right > right + 1 || node.scrollWidth > node.clientWidth + 1;
        }).map(node => node.textContent);
    });
    expect(violations, `card at ${width}px`).toEqual([]);
  }
});

test('robot trail follows a full continuous orbit, pauses offscreen and respects reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.route('**/api/appearance', r => r.fulfill({ json: { palette: null } }));
  await page.route('**/api/subscriptions/plans', r => r.fulfill({ json: [] }));
  await page.route('**/api/support/contacts', r => r.fulfill({ json: { phone: '' } }));
  await page.goto('/');
  const art = page.locator('.fy-art');
  const orbit = art.locator('.order-path');
  await art.scrollIntoViewIfNeeded();
  await expect(art).toHaveAttribute('data-in-view', '');
  const sample = await orbit.evaluate(el => {
    const animation = el.getAnimations()[0];
    const { duration, iterations } = animation.effect!.getTiming();
    animation.pause();
    const sampleAt = (fraction: number) => {
      animation.currentTime = Number(duration) * fraction;
      const t = new DOMMatrix(getComputedStyle(el).transform);
      return { x: t.a, y: t.b };
    };
    const points = [0, .25, .5, .75, .9999, 1.0001].map(sampleAt);
    const distance = (a: number, b: number) =>
      Math.hypot(points[a].x - points[b].x, points[a].y - points[b].y);
    animation.play();
    return { loop: iterations === Infinity, half: distance(0, 2), sides: distance(1, 3), seam: distance(4, 5) };
  });
  expect(sample.loop).toBe(true);
  expect(sample.half).toBeCloseTo(2);
  expect(sample.sides).toBeCloseTo(2);
  expect(sample.seam).toBeLessThan(.002);
  await page.locator('#how').scrollIntoViewIfNeeded();
  const offsets = await page.locator('.fy-how article').evaluateAll(cards => cards.map(card => {
    const { left, width } = card.getBoundingClientRect();
    const icon = card.querySelector('svg')!.getBoundingClientRect();
    return Math.abs(left + width / 2 - icon.left - icon.width / 2);
  }));
  expect(Math.max(...offsets)).toBeLessThan(1);
  await page.locator('#faq').scrollIntoViewIfNeeded();
  await expect(orbit).toHaveCSS('animation-play-state', 'paused');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(orbit).toHaveCSS('animation-name', 'none');
  await expect(page.locator('.fy-how article svg').first()).toHaveCSS('animation-name', 'none');
});
