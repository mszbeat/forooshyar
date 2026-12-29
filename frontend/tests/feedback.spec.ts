import { test, expect, type Page } from '@playwright/test';

const now = new Date().toISOString();
const ticket = {
  id: 'one',
  subject: 'پیگیری سفارش',
  category: 'other',
  status: 'OPEN',
  updatedAt: now,
  createdAt: now,
  messages: [],
};
const shop = {
  id: 'one',
  name: 'آزمایشی',
  tone: '',
  shipping: '',
  payment: '',
  workingHours: '',
  handoffMessage: '',
};
const product = { id: 'p1', title: 'پیراهن', active: true, category: 'تست', description: '', variants: [] };
const overview = {
  counts: { shops: 1, users: 1, products: 1, variants: 1, orders: 0, messages: 0, conversations: 0, waiting: 0 },
  services: { ai: { provider: 'test' }, telegram: { baseUrl: 'test' }, cache: {}, payment: {} },
  runtime: { uptimeSec: 60, memoryMb: 10 },
  recentShops: [],
  recentAudit: [],
  restartRequired: [],
  ordersByStatus: [],
};

function hold() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

async function mock(page: Page, extra: Record<string, unknown> = {}) {
  const requests: string[] = [];
  await page.addInitScript(() => {
    if (location.pathname.startsWith('/app')) localStorage.setItem('forooshyar.token', 'test-only');
    if (location.pathname.startsWith('/admin')) localStorage.setItem('forooshyar.admin', 'test-only');
  });
  const map: Record<string, unknown> = {
    '/shop': shop,
    '/assistant/knowledge': [],
    '/channels': [],
    '/admin/auth/me': { id: 'a', name: 'مدیر', email: 'admin@example.invalid' },
    '/admin/overview': overview,
    '/subscriptions/plans/plus': {
      id: 'p',
      slug: 'plus',
      name: 'پلاس',
      monthlyPrice: 1000,
      features: [],
      instagramLimit: 5,
    },
    '/subscriptions/quote': { total: 1000 },
    '/subscriptions/plans': [],
    '/products': [product],
    '/appearance': { palette: null },
    '/reports/notifications': { items: [], total: 0 },
    '/seller/support/tickets': { items: [ticket], total: 1 },
    '/seller/support/tickets/one': ticket,
    '/seller/support/unread': { items: [], total: 0 },
    '/admin/support/tickets': { items: [ticket], total: 1 },
    '/admin/support/tickets/one': ticket,
    '/admin/support/unread': { items: [], total: 0 },
    ...extra,
  };
  await page.route('**/api/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.slice(4));
    requests.push(path);
    return route.fulfill({ json: map[path] ?? {}, status: path in map ? 200 : 404 });
  });
  return requests;
}

test('product switch changes before server confirmation, then reverts on failure', async ({ page }) => {
  await mock(page);
  const patch = hold();
  await page.route('**/api/products/p1', async (route) => {
    await patch.wait;
    await route.fulfill({ status: 500, json: { message: 'دوباره تلاش کنید' } });
  });
  await page.goto('/app/products');
  await page.locator('.product-row-actions button').first().click();
  const input = page.locator('#edit-product .switch-input');
  await expect(input).toBeChecked();
  const duration = await input.evaluate(
    (el) =>
      new Promise<number>((resolve) => {
        const control = el as HTMLInputElement,
          t = performance.now();
        control.click();
        requestAnimationFrame(function tick() {
          if ((!control.checked && control.disabled) || performance.now() - t > 500)
            resolve(performance.now() - t);
          else requestAnimationFrame(tick);
        });
      }),
  );
  patch.release();
  expect(duration).toBeLessThan(400);
  await expect(input).toBeChecked();
  await expect(input).toBeEnabled();
  await expect(page.getByText('تغییر وضعیت ذخیره نشد')).toBeVisible();
  const price = page.locator('#edit-product [name=defaultPrice]');
  await price.fill(' ١۲٬۳۴۵ ');
  await expect(price).toHaveValue('12345');
});

test('plan reprices without enabling stale checkout and resumes a draft', async ({ page }) => {
  await mock(page);
  await page.goto('/plans/plus');
  const pay = page.locator('.plan-summary button').last();
  await expect(pay).toBeEnabled();
  const quote = hold();
  await page.route('**/api/subscriptions/quote', async (r) => {
    await quote.wait;
    await r.fulfill({ json: { total: r.request().postDataJSON().months * 1000 } });
  });
  const three = page.locator('.plan-month').nth(1);
  await three.click();
  await expect(three).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.plan-summary-total')).toHaveAttribute('aria-busy', 'true');
  await expect(pay).toBeDisabled();
  quote.release();
  await expect(page.locator('.plan-summary-total')).toContainText('۳٬۰۰۰');
  if (page.viewportSize()!.width < 900) {
    await expect(page.locator('.jump-to-summary')).toBeInViewport();
    await page.locator('.jump-to-summary').click();
    await expect(pay).toBeInViewport();
  }
  await page.reload();
  await expect(three).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.plan-restored')).toBeVisible();
  await expect(pay).toBeEnabled();
});

test('ticket composer saves text on failure and clears only after success', async ({ page }) => {
  await mock(page);
  let attempt = 0;
  await page.route('**/api/seller/support/tickets', (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    if (++attempt === 1) return r.fulfill({ status: 503, json: { message: 'خطای آزمایشی' } });
    return r.fulfill({ json: ticket });
  });
  await page.goto('/app/ticket');
  const create = page.locator('.support-head-actions .btn');
  await create.click();
  const title = page.locator('#new-ticket input[name=subject]'),
    body = page.locator('#new-ticket textarea');
  await title.fill(ticket.subject);
  await body.fill('ارسال سفارش چه روزی است؟');
  await page.reload();
  await create.click();
  await expect(title).toHaveValue(ticket.subject);
  const submit = page.locator('button[form=new-ticket]');
  await submit.click();
  await expect(page.getByText('ثبت تیکت انجام نشد')).toBeVisible();
  await expect(body).toHaveValue('ارسال سفارش چه روزی است؟');
  await submit.click();
  await expect(page.locator('.support-messages .ux-complete')).toContainText('تیکت ثبت شد');
  await create.click();
  await expect(body).toHaveValue('');
  await expect(title).toHaveValue('');
});

test('admin makes a single overview request and rolls back an unsuccessful status change', async ({ page }) => {
  const requests = await mock(page);
  await page.goto('/admin');
  await expect(page.locator('.adm-kpi').first()).toBeVisible();
  expect(requests.filter((q) => q === '/admin/overview')).toHaveLength(1);
  const result = hold();
  await page.route('**/api/admin/support/tickets/one/status', async (route) => {
    await result.wait;
    await route.fulfill({ status: 500, json: { message: 'خطای آزمایشی' } });
  });
  await page.goto('/admin/support');
  await page.locator('.support-ticket').click();
  const field = page.getByLabel('تغییر وضعیت', { exact: true });
  await field.selectOption('CLOSED');
  await expect(field).toHaveValue('CLOSED');
  await expect(field).toBeDisabled();
  result.release();
  await expect(field).toHaveValue('OPEN');
  await expect(page.getByText('تغییر وضعیت ذخیره نشد')).toBeVisible();
});

test('seller setup restores unfinished edits, excludes payment and clears the finished draft', async ({
  page,
}) => {
  await mock(page);
  await page.goto('/app/assistant/wizard');
  const name = page.locator('#wz-name');
  await name.fill('نام جدید');
  await page.locator('#wz-payment').fill('اطلاعات خصوصی');
  await page.reload();
  await expect(name).toHaveValue('نام جدید');
  await expect(page.locator('#wz-payment')).toHaveValue('');
  await page.getByRole('button', { name: 'ذخیره و ادامه' }).click();
  await page.getByRole('button', { name: 'ادامه', exact: true }).click();
  await expect(page.locator('progress')).toHaveAttribute('value', '3');
  await page.getByRole('button', { name: 'ذخیره نهایی' }).click();
  await expect(page.locator('.ux-finish')).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('sellora.draft.seller.one.wizard'))).toBeNull();
});

test('OTP accepts mixed digits and international notation, never stores codes in draft', async ({ page }) => {
  await mock(page, { '/auth/otp/request': {} });
  await page.goto('/login');
  await page.getByText('ورود با کد یک‌بارمصرف', { exact: true }).click();
  await page.locator('#otpPhone').fill(' +۹۸ (۰) ٩١٢-۳۴۵-۶۷۸۹ ');
  const request = page.waitForRequest('**/api/auth/otp/request');
  await page.locator('.authx-submit').click();
  expect((await request).postDataJSON().phone).toBe('09123456789');
  await page.locator('#otpCode').fill('٠١ ۲۳۴ ۵');
  await expect(page.locator('#otpCode')).toHaveValue('012345');
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('012345');
});

test('a late conversation response cannot replace the selected customer or draft', async ({ page }) => {
  const customers = ['a', 'b'].map((chatId) => ({
    chatId,
    name: 'مشتری ' + chatId,
    platform: 'RUBIKA',
    lastSeenAt: now,
  }));
  const detail = (index: number) => ({ conversation: customers[index], orders: [], messages: [] });
  await mock(page, {
    '/chat/conversations': { items: customers, counts: { all: 2, pending: 0, open: 2 } },
    '/chat/conversations/b': detail(1),
  });
  const delayed = hold();
  await page.route('**/api/chat/conversations/a', async (r) => {
    await delayed.wait;
    await r.fulfill({ json: detail(0) });
  });
  await page.goto('/app/conversations');
  const request = page.waitForRequest('**/api/chat/conversations/a');
  await page.locator('.conv-row').first().click();
  await request;
  const back = page.locator('.conv-back');
  if (await back.isVisible()) await back.click();
  await page.locator('.conv-row').nth(1).click();
  const editor = page.locator('.conv-input');
  await editor.fill('متن دوم');
  await expect(editor).toHaveValue('متن دوم');
  const finished = page.waitForResponse('**/api/chat/conversations/a');
  delayed.release();
  await finished;
  await expect(page.locator('.conv-thread-id')).toContainText('مشتری b');
  await expect(editor).toHaveValue('متن دوم');
  if (await back.isVisible()) await back.click();
  await page.locator('.conv-row').first().click();
  await expect(page.locator('.conv-thread-id')).toContainText('مشتری a');
  await expect(editor).toHaveValue('');
});

test('RTL demo changes topic entirely without motion and keeps controls at 44px', async ({ page }) => {
  await mock(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const topic = page.locator('.chips button').nth(1);
  await topic.click();
  await expect(topic).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#demo-conversation')).toContainText('پیشتاز');
  await expect(page.locator('#plane')).toHaveCSS('animation-name', 'none');
  await expect(topic).toHaveCSS('transition-duration', '0s');
  expect(
    await page.evaluate(() =>
      [...document.querySelectorAll('button,a,summary')]
        .filter(
          (el) => el instanceof HTMLElement && el.offsetWidth && Math.min(el.offsetWidth, el.offsetHeight) < 44,
        )
        .map((el) => el.className),
    ),
  ).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});

test('unfinished new product restores the selected category and normalized price, then clears on save', async ({
  page,
}) => {
  await mock(page);
  let saved: Record<string, unknown> | null = null;
  await page.route('**/api/products', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const data = route.request().postDataJSON();
    saved = data;
    return route.fulfill({ json: { ...product, id: 'p2', ...data } });
  });
  await page.goto('/app/products?new=1');
  const form = page.locator('#new-product');
  await form.locator('[name=title]').fill('کیف چرمی');
  await form.locator('[name=defaultPrice]').fill('۱۲۳٬۰۰۰');
  await form.getByRole('button', { name: 'زنانه', exact: true }).click();
  await page.reload();
  await expect(form.locator('[name=title]')).toHaveValue('کیف چرمی');
  await expect(form.locator('[name=defaultPrice]')).toHaveValue('123000');
  await expect(form.getByRole('button', { name: 'زنانه', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.locator('button[form=new-product][value=save]').click();
  await expect(form).not.toBeVisible();
  expect(saved).toMatchObject({ title: 'کیف چرمی', category: 'زنانه', defaultPrice: 123000 });
  expect(await page.evaluate(() => sessionStorage.getItem('sellora.draft.seller.one.new-product'))).toBeNull();
});
