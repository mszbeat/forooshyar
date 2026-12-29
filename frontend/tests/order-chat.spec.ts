import { test, expect } from '@playwright/test';

test('order details cover the seller shell and open the correct conversation', async ({ page }) => {
  const chatId = 'rubika:user-13';
  const order = {
    id: 'order',
    chatId,
    code: 'FY-TEST',
    status: 'AWAITING_PAYMENT',
    createdAt: new Date().toISOString(),
    items: [{ id: 'item', title: 'کتاب', quantity: 1, price: 20000 }],
    total: 20000,
    subtotal: 20000,
    discount: 0,
    shippingCost: 0,
    customerName: 'نام نمونه',
    customerPhone: '',
    address: 'تهران',
  };
  let fetchedEmbeddedChat = false;
  await page.addInitScript(() => localStorage.setItem('forooshyar.token', 'test-only'));
  await page.route('**/api/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    if (path.endsWith('/orders/order/messages')) fetchedEmbeddedChat = true;
    const fixtures: Record<string, unknown> = {
      '/api/shop': { id: 'shop', name: 'فروشگاه آزمایشی' },
      '/api/orders': [order],
      '/api/orders/summary': {},
      '/api/receipts/review-queue': [],
      '/api/reports/notifications': { items: [], total: 0 },
      '/api/chat/conversations': { items: [], counts: { all: 0, pending: 0, open: 0 } },
      ['/api/chat/conversations/' + chatId]: {
        conversation: { chatId, name: 'نام نمونه', platform: 'RUBIKA', username: '', lastSeenAt: order.createdAt, lastReplySource: 'handoff' },
        messages: [
          { id: 'one', direction: 'out', author: 'seller', text: 'ساعت پنج مناسب است؟', at: order.createdAt },
          { id: 'two', direction: 'in', author: 'customer', text: 'درخواست تست', at: order.createdAt,
            replyToId: 'one', replyFrom: 'out', replyText: 'ساعت پنج مناسب است؟' },
        ],
        orders: [],
      },
    };
    return route.fulfill({ json: fixtures[path] ?? { items: [], unread: 0, total: 0 } });
  });
  await page.goto('/app/orders');
  await page.getByRole('button', { name: 'جزئیات', exact: true }).first().click();
  const overlay = page.locator('body > .overlay');
  await expect(overlay).toBeVisible();
  await expect(overlay).toHaveCSS('backdrop-filter', /blur/);
  const viewport = page.viewportSize()!;
  expect(await overlay.boundingBox()).toMatchObject({ x: 0, y: 0, ...viewport });
  await expect(overlay.locator('.chat, .composer')).toHaveCount(0);
  expect(fetchedEmbeddedChat).toBe(false);
  await overlay.getByRole('link', { name: 'نمایش صفحه چت کاربر' }).click();
  await expect(page).toHaveURL(/conversations\/?\?chat=rubika%3Auser-13/);
  await expect(page.getByText('درخواست تست', { exact: true })).toBeVisible();
  const quote = page.locator('.msg-in blockquote');
  await expect(quote).toContainText('پاسخ به شما');
  await expect(quote).toContainText('ساعت پنج مناسب است؟');
  await expect(page.locator('.conv-thread-id')).toContainText('ارجاع به فروشنده');
  await expect(page.locator('.conv-thread-id')).not.toContainText('پاسخ AI');
});
