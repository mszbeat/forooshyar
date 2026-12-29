import { expect, test } from '@playwright/test';

/**
 * فرم در هر دو عرض در دسترس است. تصویر کناری فقط در نمایشگر بزرگ دیده می‌شود.
 */
test.describe('login/register toggle', () => {
  test('toggle keeps form, welcome card and submit visible', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'ورود به پنل فروشنده' })).toBeVisible();
    await expect(page.getByRole('button', { name: /ورود به پنل/ })).toBeVisible();

    await page.getByRole('tab', { name: 'ثبت‌نام' }).click();

    // فرم ثبت‌نام (نام فروشگاه + دکمه‌ی ساخت) در همان صفحه ظاهر می‌شود.
    await expect(page.getByRole('heading', { name: 'ساخت حساب فروشنده' })).toBeVisible();
    await expect(page.getByLabel(/نام فروشگاه/)).toBeVisible();
    await expect(page.getByRole('button', { name: /ساخت فروشگاه/ }).first()).toBeVisible();

    // در صفحه‌های کوچک، فرم تمام عرض را در اختیار دارد.
    const desktop = (page.viewportSize()?.width ?? 1280) > 850;
    await expect(page.locator('.authx-visual')).toBeVisible({ visible: desktop });

    // همه‌ی عناصر کلیدی داخل قاب دید (viewport) هستند.
    const inViewport = await page.evaluate(() => {
      const els = [
        document.querySelector('header'),
        document.querySelector('.authx-form-card'),
        ...(window.innerWidth > 850 ? [document.querySelector('.authx-visual')] : []),
        document.querySelector('.authx-submit'),
      ];
      return els.every((el) => {
        if (!el) return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 &&
          rect.left >= -1 && rect.right <= window.innerWidth + 1 &&
          rect.top >= -1 && rect.bottom <= window.innerHeight + 1;
      });
    });
    expect(inViewport).toBe(true);

    // برگشت به ورود هم همان چیدمان را نگه می‌دارد.
    await page.getByRole('tab', { name: 'ورود' }).click();
    await expect(page.getByRole('heading', { name: 'ورود به پنل فروشنده' })).toBeVisible();
    await expect(page.getByRole('button', { name: /ورود به پنل/ })).toBeVisible();
  });

  test('direct /login?mode=register opens register in place', async ({ page }) => {
    await page.goto('/login?mode=register');
    await expect(page.getByRole('heading', { name: 'ساخت حساب فروشنده' })).toBeVisible();
    await expect(page.getByLabel(/نام فروشگاه/)).toBeVisible();
    const desktop = (page.viewportSize()?.width ?? 1280) > 850;
    await expect(page.locator('.authx-visual')).toBeVisible({ visible: desktop });
  });

  test('register without terms shows inline error', async ({ page }) => {
    await page.goto('/login?mode=register');
    await page.getByLabel(/نام فروشگاه/).fill('فروشگاه تست');
    await page.getByRole('textbox', { name: 'ایمیل' }).fill('test@example.com');
    await page.locator('#password').fill('password123');
    await page.locator('.authx-submit').click();
    await expect(page.getByText(/شرایط استفاده را بپذیرید/)).toBeVisible();
  });

  test('only the field list scrolls on a short screen', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 620 });
    await page.goto('/login');
    const header = page.locator('header');
    await expect(header.getByRole('link', { name: /^(ورود|شروع رایگان)$/ })).toHaveCount(0);
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', /icon\.svg/);
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('footer')).toHaveCount(0);
    await expect(page.locator('#password')).toBeInViewport({ ratio: 1 });
    await page.getByRole('tab', { name: 'ثبت‌نام' }).click();
    await expect(page.locator('#regPhone')).toBeAttached();
    const fields = page.locator('.authx-fields');
    await fields.evaluate(el => { el.scrollTop = el.scrollHeight; });
    expect(await fields.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await expect(page.locator('#regPhone')).toBeInViewport({ ratio: 1 });
    for (const part of [header, page.locator('.authx-submit'), page.locator('#terms')]) {
      await expect(part).toBeInViewport({ ratio: 1 });
    }
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(1);
  });

  test('N2 mark follows the current device and ignores the retired preference', async ({ page }) => {
    await page.addInitScript(()=>localStorage.setItem('forooshyar.theme','light'));
    await page.goto('/login');
    const mark = page.locator('header svg.sellora-brand-mark');
    await expect(mark).toHaveAttribute('viewBox','0 0 320 320');
    await expect(mark).toBeVisible();
    await expect(page.locator('header .sellora-brand-mark--light')).toHaveCount(0);
    await expect(page.locator('.theme-toggle')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-theme','light');
    await page.emulateMedia({colorScheme:'dark'});
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
    await expect(mark).toBeVisible();
    const favicon = await page.locator('link[rel="icon"]').first().getAttribute('href');
    expect(favicon).toMatch(/icon\.svg/);
    const icon = await page.request.get(favicon!);
    expect(icon.ok()).toBe(true);
    expect(await icon.text()).toContain('viewBox="0 0 320 320"');
  });

  test('screenshot: register layout', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/appearance', r => r.fulfill({ json: { palette: null } }));
    // Pin the renderer for reproducible pixels regardless of host GPU support.
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
        value(this: HTMLCanvasElement, type: string, ...args: unknown[]) {
          return type.startsWith('webgl') ? null : Reflect.apply(original, this, [type, ...args]);
        },
      });
    });
    await page.goto('/login?mode=register');
    await expect(page.getByRole('heading', { name: 'ساخت حساب فروشنده' })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => {
      const frame = document.querySelector<HTMLCanvasElement>('.silk-still-first');
      return frame?.getContext('2d')?.getImageData(0, 0, 1, 1).data[3] === 255;
    });
    await expect(page).toHaveScreenshot('login-register.png', { fullPage: false });
  });
});
