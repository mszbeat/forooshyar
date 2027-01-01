import { expect, test, type Page } from '@playwright/test';

test('hero shows the robot and all channels, sample questions stay local', async ({ page }) => {
  const calls: string[] = [];
  await page.route('**/api/**', route => {
    calls.push(decodeURIComponent(route.request().url()), route.request().postData() ?? '');
    return route.fulfill({ json: [] });
  });
  await page.goto('/');
  await expect(page.locator('.art .robot')).toHaveAttribute('src', /brand(?:%2F|\/)yar\.webp/);
  const channels = page.getByRole('group', { name: 'پیام‌رسان‌ها' });
  for (const name of ['اینستاگرام', 'تلگرام', 'بله', 'روبیکا']) {
    await expect(channels.getByRole('img', { name })).toBeVisible();
  }
  await expect(page.locator('#sample-thread, .preview-product')).toHaveCount(0);
  await page.locator('#features').scrollIntoViewIfNeeded();
  const question = page.getByLabel('سؤال از فروشگاه نمونه');
  await question.fill('ارسال به سمنان دارید؟');
  await question.press('Enter');
  await expect(page.locator('#demo-conversation .answer')).toContainText('پیشتاز');
  expect(calls.join(' ')).not.toContain('سمنان');
  await expect(question).toHaveValue('');
});

const order = (i: number) => ({
  id: 'item-' + i, status: 'PAID', code: 'FY-' + i, customerName: 'خریدار', customerPhone: '',
  address: 'تهران', createdAt: new Date().toISOString(), total: 25000, subtotal: 25000,
  shippingCost: 0, discount: 0, items: [{ id: 'one', title: 'کتاب', price: 25000, quantity: 1 }],
});

async function seller(page: Page) {
  await page.addInitScript(() => localStorage.setItem('forooshyar.token', 'test-only'));
  await page.route('**/api/**', route => {
    const { pathname, searchParams } = new URL(route.request().url());
    const fixtures: Record<string, unknown> = {
      '/api/shop': { id: 'shop', name: 'بوتیک باران' },
      '/api/orders/summary': { counts: { PAID: 73 }, paidLast24h: 2, revenueLast24h: 50000, awaitingPayment: 0 },
      '/api/orders/item-72': order(72),
      '/api/receipts/review-queue': [],
      '/api/channels': [],
      '/api/reports/summary': {
        products: { total: 1, active: 1 }, variants: { total: 1, lowStock: 1, outOfStock: 0 },
        inventory: { totalStock: 3, value: 75000 }, recent: [],
        sales: {
          today: { revenue: 50000, units: 2 }, week: { revenue: 50000, units: 2 },
          previousWeek: { revenue: 25000, units: 1 },
          series: Array.from({ length: 7 }, (_, i) => ({ date: '2026-12-' + (20 + i), units: i === 6 ? 2 : 0, revenue: i === 6 ? 50000 : 0 })),
        },
      },
      '/api/reports/attention': [],
      '/api/chat/conversations': { items: [], counts: { pending: 0 } },
    };
    if (pathname === '/api/orders') {
      const after = searchParams.get('after');
      const q = searchParams.get('q');
      const rows = q ? (q === '۷۲' ? [order(72)] : []) : after === 'item-29' ? [order(30)] : Array.from({ length: 31 }, (_, i) => order(i));
      return route.fulfill({ json: rows });
    }
    return route.fulfill({ json: fixtures[pathname] ?? { items: [], unread: 0, total: 0 } });
  });
}

test('dashboard tasks open filtered history with full totals, pagination and server search', async ({ page }) => {
  await seller(page);
  await page.goto('/app');
  await expect(page.locator('.sales-comparison')).toContainText('۲۵٬۰۰۰');
  await page.getByRole('button', { name: 'تعداد', exact: true }).click();
  await expect(page.locator('.sales-comparison')).toContainText('۱ قلم');
  await page.locator('.sales-tasks a').click();
  await expect(page.getByRole('tab', { name: /پرداخت‌شده.*۷۳/ })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'صفحهٔ بعد' }).click();
  await expect(page.locator('#order-item-30')).toBeVisible();
  await page.getByLabel('جست‌وجوی سفارش').fill('۷۲');
  await expect(page.locator('#order-item-72')).toBeVisible();
  await expect(page.locator('#order-item-30')).toHaveCount(0);
});

test('older orders open directly and close with Escape', async ({ page }) => {
  await seller(page);
  await page.goto('/app/orders?order=item-72');
  await expect(page.locator('body > .overlay')).toContainText('FY-72');
  await expect(page.getByRole('dialog').getByRole('button', { name: 'بستن', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('body > .overlay')).toHaveCount(0);
});

test('the seller returns to the requested order after signing in', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.goto('/app/orders?order=item-72');
  await expect(page).toHaveURL(/login\?next=/);
  expect(new URL(page.url()).searchParams.get('next')).toBe('/app/orders?order=item-72');
});

test('an order load failure can be retried without an empty shop prompt', async ({ page }) => {
  await seller(page);
  await page.route('**/api/orders?*', route => route.fulfill({ status: 503, json: {} }), { times: 1 });
  await page.goto('/app/orders');
  await expect(page.getByText('هنوز سفارشی ثبت نشده')).toHaveCount(0);
  await page.getByRole('button', { name: 'تلاش دوباره', exact: true }).click();
  await expect(page.locator('#order-item-0')).toBeVisible();
});

test('customer details stay centered above navigation while order history scrolls', async ({ page }) => {
  await seller(page);
  const now = new Date().toISOString();
  await page.route('**/api/chat/customers', route => route.fulfill({ json: { items: [{
    chatId: 'c1', name: 'مریم رضایی', username: 'maryam', orders: 20, paidOrders: 20, value: 500000,
    messageCount: 30, segments: { buyer: true, repeat: true }, firstSeenAt: now, lastActivityAt: now,
  }] } }));
  await page.route('**/api/orders', route => route.fulfill({
    json: Array.from({ length: 20 }, (_, i) => ({ ...order(i), chatId: 'c1' })),
  }));
  await page.goto('/app/customers');
  const customer = page.getByRole('button', { name: 'مریم رضایی' });
  await customer.click();
  const dialog = page.getByRole('dialog', { name: /جزئیات مشتری/ });
  await expect(dialog).toContainText('FY-19');
  await expect.poll(() => dialog.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return Math.max(Math.abs(rect.left + rect.right - innerWidth), Math.abs(rect.top + rect.bottom - innerHeight));
  })).toBeLessThan(2);
  await expect(dialog).toBeInViewport({ ratio: 1 });
  const note = dialog.getByLabel('یادداشت فروشنده');
  await note.fill('سفارش بعدی');
  await expect(dialog.locator('.modal-head')).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('link', { name: 'باز کردن گفتگو' })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(customer).toBeFocused();
  await customer.press('Enter');
  await expect(note).toHaveValue('سفارش بعدی');
  await page.mouse.click(5, 5);
  await expect(dialog).toHaveCount(0);
});
