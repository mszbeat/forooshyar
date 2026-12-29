import { silkSize, silkColor } from '../lib/silk-wave';
import { expect, test } from '@playwright/test';
import { contrast, onColor, defaultAppearance, defaults, colorIssue } from '../lib/appearance-palette';
test('petrol landing uses compact plans, direct purchase links, single-open questions and a home-only footer', async ({
  page,
}) => {
  await page.route('**/api/appearance', (r) => r.fulfill({ json: { palette: null } }));
  await page.route('**/api/support/contacts', (r) => r.fulfill({ json: {} }));
  await page.route('**/api/subscriptions/plans', (r) =>
    r.fulfill({ json: [{ id: 'p', slug: 'pro', name: 'پرو', monthlyPrice: 490000 }] }),
  );
  await page.goto('/');
  await expect(page.locator('.home-footer')).toHaveCount(1);
  await expect(page.locator('.tier')).toHaveAttribute('href', '/plans/pro');
  await page.locator('.compare').click();
  await expect(page.locator('#comparison')).not.toHaveAttribute('inert', '');
  await expect(page.locator('dialog')).toHaveCount(0);
  const questions = page.locator('.qa button');
  await expect(questions).toHaveCount(6);
  await questions.nth(1).click();
  await questions.nth(3).click();
  await expect(page.locator('.qa button[aria-expanded=true]')).toHaveCount(1);
  await expect(questions.nth(3)).toHaveAttribute('aria-expanded', 'true');
  for (const route of ['/login', '/support']) {
    await page.goto(route);
    await expect(page.locator('.home-footer')).toHaveCount(0);
  }
});
test('admin can change primary color, preview and save; invalid contrast cannot be saved', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('forooshyar.admin', 'test-only'));
  let palette = defaultAppearance;
  await page.route('**/api/**', (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === '/api/admin/auth/me')
      return r.fulfill({ json: { id: 'test', name: 'مدیر', email: 'admin@example.invalid' } });
    if (path === '/api/admin/appearance' && r.request().method() === 'PUT') {
      palette = r.request().postDataJSON();
      return r.fulfill({ json: { palette } });
    }
    if (path === '/api/admin/appearance' || path === '/api/appearance')
      return r.fulfill({ json: { palette } });
    if (path === '/api/admin/support/unread') return r.fulfill({ json: { items: [], total: 0 } });
    return r.fulfill({ json: {}, status: 404 });
  });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/admin/appearance');
  await expect(page.locator('.palette-options button')).toHaveCount(4);
  await page.getByRole('button', { name: 'کهربایی', exact: true }).click();
  await page.getByRole('textbox', { name: 'رنگ اصلی (کد هگز)' }).fill('#ac5931');
  await page.getByRole('button', { name: 'آبی نفتی', exact: true }).click();
  await page.getByRole('button', { name: 'دارک', exact: true }).click();
  await page.getByRole('textbox', { name: 'رنگ اصلی (کد هگز)' }).fill('#7957A5');
  await expect(page.locator('.sample-action')).toHaveCSS('background-color', 'rgb(121, 87, 165)');
  await page.getByRole('button', { name: 'اعمال و ذخیره' }).click();
  await expect(page.locator('.palette-save [role=status]')).toContainText('فعال');
  expect(palette.presets?.amber.light.primary).toBe('#ac5931');
  expect(palette.light.primary).toBe('#0c4964');
  expect(palette.dark.primary).toBe('#7957a5');
  await expect(page.locator('html')).toHaveCSS('--site-primary', '#7957a5');
  await expect(page.locator('.site-footer')).toHaveCount(0);
  await page.getByRole('textbox', { name: 'متن اصلی (کد هگز)' }).fill('#080809');
  await expect(page.getByRole('button', { name: 'اعمال و ذخیره' })).toBeDisabled();
});

test('four complete light and dark palettes meet AA contrast', () => {
  expect(Object.keys(defaults.presets)).toEqual(['petrol', 'jade', 'amber', 'coral']);
  for (const pair of Object.values(defaults.presets)) {
    for (const colors of [pair.light, pair.dark]) {
      expect(colorIssue(colors)).toBe('');
      expect(contrast(colors.primary, onColor(colors.primary))).toBeGreaterThanOrEqual(4.5);
    }
  }
});
test('cloth is unblurred and pauses under reduced motion', async ({ page }) => {
  await page.route('**/api/appearance', (r) => r.fulfill({ json: { palette: null } }));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/login');
  const folds = page.locator('.silk-folds');
  await expect(folds).toHaveCount(1);
  await expect(page.locator('.silk-ambient')).toHaveAttribute('data-renderer', /gpu|fallback/);
  await expect(page.locator('html')).toHaveAttribute('data-motion-paused', 'true');
  await expect(page.locator('.silk-still-second')).toHaveCSS('animation-name', 'none');
  await expect(folds).toHaveCSS('filter', 'none');
  await expect(folds).toHaveCSS('animation-name', 'none');
});
test('saved support contacts appear in both landing footer and public contact page', async ({ page }) => {
  const contacts = {
    phone: '+98 912 000 0000',
    email: 'support@example.invalid',
    telegram: 'https://t.me/sellora_example',
    instagram: 'https://www.instagram.com/sellora_example/',
    hours: 'شنبه تا چهارشنبه',
  };
  await page.route('**/api/support/contacts', (r) => r.fulfill({ json: contacts }));
  await page.route('**/api/appearance', (r) => r.fulfill({ json: { palette: null } }));
  await page.goto('/');
  await expect(page.locator('.home-footer a[href="mailto:support@example.invalid"]')).toBeVisible();
  await expect(page.locator('.home-footer a[href="tel:+989120000000"]')).toBeVisible();
  await page.locator('.home-footer').getByRole('link', { name: 'تماس با ما', exact: true }).click();
  await expect(page).toHaveURL(/support\/?\?contact=1/);
  await expect(page.getByRole('heading', { name: 'تماس با ما' })).toBeVisible();
  await expect(page.locator('a[href="mailto:support@example.invalid"]')).toBeVisible();
  await expect(page.locator('a[href="https://t.me/sellora_example"]')).toBeVisible();
  await expect(page.getByText('شنبه تا چهارشنبه')).toBeVisible();
});

test('first paint follows device even when scripts for hydration are unavailable', async ({ page }) => {
  await page.route('**/*.js*', (r) => r.abort());
  for (const colorScheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'system');
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
    await expect(page.locator('html')).toHaveCSS('--site-bg', defaultAppearance[colorScheme].background);
  }
});

test('seller menu ends with mode selection, remembers overrides and follows system changes', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('forooshyar.token', 'test-only'));
  await page.route('**/api/**', (r) => {
    const path = new URL(r.request().url()).pathname;
    return r.fulfill({
      json:
        path === '/api/shop'
          ? { id: 'a', name: 'نمونه' }
          : path === '/api/appearance'
            ? { palette: null }
            : path === '/api/products'
              ? []
              : { items: [], total: 0 },
    });
  });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/app/products');
  const root = page.locator('html');
  const mobile = (page.viewportSize()?.width ?? 1280) < 901;
  if (mobile) await page.locator('#nav-toggle').click();
  const trigger = page.locator('.sidebar-foot > :last-child [aria-controls=theme-options]');
  await expect(trigger).toHaveAccessibleName('تم، تم دستگاه');
  await trigger.click();
  await page.getByRole('button', { name: 'دارک', exact: true }).click();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  if (mobile) await page.locator('#nav-toggle').click();
  await trigger.click();
  await page.getByRole('button', { name: 'روشن', exact: true }).click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(root).toHaveAttribute('data-theme', 'light');
  await trigger.click();
  await page.getByRole('button', { name: 'تم دستگاه', exact: true }).click();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(root).toHaveAttribute('data-theme', 'light');
});
test('admin contact edits save and refresh footer and explicit contact page', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('forooshyar.admin', 'test-only'));
  let contacts = { phone: '', email: '', telegram: '', instagram: '', hours: '' };
  await page.route('**/api/**', (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === '/api/admin/auth/me')
      return r.fulfill({ json: { id: 'test', name: 'مدیر', email: 'admin@example.invalid' } });
    if (path === '/api/admin/support/contacts' && r.request().method() === 'PATCH') {
      contacts = r.request().postDataJSON();
      return r.fulfill({ json: contacts });
    }
    if (path === '/api/admin/support/contacts' || path === '/api/support/contacts')
      return r.fulfill({ json: contacts });
    if (path === '/api/appearance') return r.fulfill({ json: { palette: null } });
    if (path === '/api/admin/support/unread') return r.fulfill({ json: { items: [], total: 0 } });
    if (path === '/api/admin/support/legacy-count') return r.fulfill({ json: { total: 0 } });
    if (path === '/api/admin/support/tickets')
      return r.fulfill({ json: { items: [], total: 0, unread: 0, page: 1 } });
    return r.fulfill({ json: {}, status: 404 });
  });
  await page.goto('/admin/support');
  await page.getByRole('button', { name: 'اطلاعات تماس', exact: true }).click();
  await page.locator('#support-contacts').getByLabel('شماره تماس').fill('۰۹۱۲۰۰۰۰۰۰۰');
  await page.locator('#support-contacts').getByLabel('ایمیل', { exact: true }).fill('help@example.invalid');
  await page.locator('#support-contacts').getByLabel('لینک تلگرام').fill('https://t.me/sellora_example');
  await page.getByRole('button', { name: 'ذخیره', exact: true }).click();
  await expect(page.getByText('اطلاعات تماس ذخیره شد')).toBeVisible();
  expect(contacts.email).toBe('help@example.invalid');
  await page.goto('/');
  await expect(page.locator('.home-footer a[href="mailto:help@example.invalid"]')).toBeVisible();
  await expect(page.locator('.home-footer a[href="tel:09120000000"]')).toBeVisible();
  await page.goto('/support?contact=1');
  await expect(page.locator('a[href="mailto:help@example.invalid"]')).toBeVisible();
});
test('mobile cloth has bounded rendering and no live backdrop filter', async ({ page }) => {
  await page.goto('/login');
  const cloth = page.locator('.silk-ambient');
  await expect(cloth).toHaveAttribute('data-renderer', /gpu|fallback/);
  const pixels = await cloth
    .locator('canvas:visible')
    .first()
    .evaluate((c) => (c as HTMLCanvasElement).width * (c as HTMLCanvasElement).height);
  expect(pixels).toBeLessThanOrEqual((page.viewportSize()?.width ?? 1280) <= 760 ? 320000 : 1500000);
  if ((page.viewportSize()?.width ?? 1280) <= 760)
    await expect(page.locator('.fy-header')).toHaveCSS('backdrop-filter', 'none');
});

test('silk field deforms over time while keeping a subdued dark palette', () => {
  const palette = { base: [0, 0, 0], surface: [10, 10, 10], accent: [6, 178, 103], text: [255, 255, 255] };
  const samples = Array.from({ length: 24 }, (_, i) => silkColor(i / 24, 0.5, 0, palette));
  const next = Array.from({ length: 24 }, (_, i) => silkColor(i / 24, 0.5, 2, palette));
  expect(samples).not.toEqual(next);
  expect(Math.max(...samples.flat(), ...next.flat())).toBeLessThan(45);
  for (const [w, h, dpr, mobile] of [
    [1920, 1080, 2, false],
    [390, 844, 3, true],
  ] as const) {
    const size = silkSize(w, h, dpr, mobile);
    expect(size.width * size.height).toBeLessThanOrEqual(mobile ? 320000 : 1500000);
    expect(size.width).toBeGreaterThan(mobile ? 144 : 240);
    expect(Math.abs(size.width / size.height - w / h)).toBeLessThan(0.02);
  }
});

test('signed-in landing primary CTA has accessible contrast', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('forooshyar.token', 'test-only'));
  await page.route('**/api/appearance', (r) => r.fulfill({ json: { palette: null } }));
  await page.goto('/');
  const cta = page.locator('.hero .go');
  await expect(cta).toBeVisible();
  await expect(cta).toHaveAttribute('href', '/app');
  await expect(cta).toHaveCSS('color', 'rgb(255, 255, 255)');
});

test('publishing a preset keeps independent edits and the cached choice on a cold reload', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('forooshyar.admin', 'test-only'));
  let palette = defaultAppearance;
  let reject = true;
  await page.route('**/api/**', (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === '/api/admin/auth/me')
      return r.fulfill({ json: { id: 'a', name: 'مدیر', email: 'admin@example.invalid' } });
    if (path === '/api/admin/appearance' && r.request().method() === 'PUT') {
      if (reject) return r.fulfill({ status: 503, json: { message: 'دوباره امتحان کنید' } });
      palette = r.request().postDataJSON();
    }
    if (path.endsWith('/appearance')) return r.fulfill({ json: { palette } });
    return r.fulfill({ status: 404, json: {} });
  });
  await page.goto('/admin/appearance');
  await page.getByRole('button', { name: 'مرجانی', exact: true }).click();
  const hex = page.getByRole('textbox', { name: 'رنگ اصلی (کد هگز)' });
  await hex.fill('#gggggg');
  await expect(page.getByRole('button', { name: 'اعمال و ذخیره' })).toBeDisabled();
  await hex.fill('ff907b');
  await page.getByRole('button', { name: 'دارک', exact: true }).click();
  await hex.fill('#FF9871');
  await page.getByRole('button', { name: 'اعمال و ذخیره' }).click();
  await expect(page.getByText('دوباره امتحان کنید')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-preset', 'petrol');
  await expect(hex).toHaveValue('#FF9871');
  reject = false;
  await page.getByRole('button', { name: 'تلاش مجدد', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-preset', 'coral');
  await expect(page.locator('html')).toHaveCSS('--site-primary', '#ff907b');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveCSS('--site-primary', '#ff9871');
  await page.route('**/*.js*', (r) => r.abort());
  await page.goto('/');
  await expect(page.locator('html')).toHaveCSS('--site-primary', '#ff9871');
  await expect(page.locator('html')).toHaveAttribute('data-preset', 'coral');
});
