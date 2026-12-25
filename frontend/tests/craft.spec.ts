import { expect, test } from '@playwright/test';

// These tests intercept the API; no actual product/merchant data is created.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('forooshyar.token', 'craft-test-token'));
  await page.route('**/api/**', async route => {
    switch (new URL(route.request().url()).pathname) {
      case '/api/shop':
        return route.fulfill({ json: { id: 'test', name: 'بوتیک تست' } });
      case '/api/reports/notifications':
        return route.fulfill({ json: { total: 0, items: [] } });
      case '/api/products':
        return route.fulfill({ json: [] });
      default:
        return route.fulfill({ json: {}, status: 404 });
    }
  });
});

test('seller quick search and redundant profile pricing link are removed', async ({page})=>{
  await page.goto('/app/import');
  await expect(page.getByRole('button',{name:/جست‌وجوی سریع/})).toHaveCount(0);
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('combobox',{name:'جست‌وجوی صفحات'})).toHaveCount(0);
  await expect(page.getByRole('link',{name:'کدهای تخفیف',includeHidden:true})).toHaveCount(1);
});

test('uploader validates, sends unchanged multipart payload, shows actual pending/result and warning toast', async ({ page }) => {
  let release: () => void = () => {};
  const wait = new Promise<void>(resolve => { release = resolve; });
  let contentType = '';
  await page.route('**/api/catalog/import', async route => {
    contentType = route.request().headers()['content-type'];
    await wait;
    await route.fulfill({ json: { imported: 2, failed: 1, results: [{ row: 4, status: 'failed', errors: ['stock invalid'] }] } });
  });
  await page.goto('/app/import');
  const input = page.locator('input[type=file]');
  const start = page.getByRole('button', { name: 'شروع بارگذاری' });
  await expect(start).toBeDisabled();
  await input.setInputFiles({ name: 'invalid.txt', mimeType:'text/plain', buffer:Buffer.from('x') });
  await expect(page.locator('.craft-toast[data-tone=warning]')).toBeVisible();
  await expect(start).toBeDisabled();
  await input.setInputFiles({ name: 'catalog.csv', mimeType:'text/csv', buffer:Buffer.from('code,name,price,stock\nTS,Test,1000,1') });
  await expect(start).toBeEnabled();
  await start.click();
  await expect(page.locator('.craft-upload')).toHaveAttribute('data-busy','true');
  await expect(page.getByRole('button', {name:'حذف فایل'})).toBeDisabled();
  release();
  await expect(page.getByText('نتیجه پردازش', {exact:true})).toBeVisible();
  expect(contentType).toContain('multipart/form-data');
  await expect(page.getByText('۲ موفق و ۱ ناموفق.', {exact:true})).toBeVisible();
  await expect(page.locator('.craft-upload')).toHaveAttribute('data-completed','true');
  await page.getByRole('button',{name:'حذف فایل'}).click();
  await expect(start).toBeDisabled();
});

test('reduced motion disables the expensive mesh and CSS background motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion:'reduce' });
  await page.goto('/app/import');
  await expect(page.locator('.silk-ambient canvas')).toHaveCount(1);
  const canvas=page.locator('.silk-ambient canvas');
  await page.waitForFunction(()=>{const c=document.querySelector<HTMLCanvasElement>('.silk-ambient canvas');return c?.width===144||c?.width===240});
  const sample=await canvas.evaluate(e=>(e as HTMLCanvasElement).toDataURL());
  await page.waitForTimeout(500);
  expect(await canvas.evaluate(e=>(e as HTMLCanvasElement).toDataURL())).toBe(sample);
});
