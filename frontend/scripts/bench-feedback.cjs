// Run against a local production build. Each sample has an empty browser context.
// The fixtures hold successful API responses for 180 ms. No merchant data is used.
const { chromium } = require('@playwright/test');
const product = { id: 'p1', title: 'پیراهن', active: true, category: 'تست', description: '', variants: [] };
const ticket = { id: 'x', subject: 'تست', category: 'other', status: 'OPEN', updatedAt: new Date().toISOString() };
const overview = {
  counts: { shops: 1, users: 1, products: 1, variants: 1, orders: 0, messages: 0, conversations: 0, waiting: 0 },
  services: { ai: { provider: 'test' }, telegram: { baseUrl: 'test' }, cache: {}, payment: {} },
  runtime: { uptimeSec: 60, memoryMb: 10 },
  recentShops: [],
  recentAudit: [],
  restartRequired: [],
  ordersByStatus: [],
};
const map = {
  '/shop': { id: 'one', name: 'نمونه' },
  '/admin/auth/me': { id: 'test', name: 'مدیر', email: 'admin@example.invalid' },
  '/admin/overview': overview,
  '/subscriptions/plans/plus': {
    id: 'p',
    slug: 'plus',
    name: 'پلاس',
    monthlyPrice: 1000,
    features: [],
    instagramLimit: 5,
  },
  '/subscriptions/quote': { total: 3000 },
  '/subscriptions/plans': [],
  '/products': [product],
  '/products/p1': product,
  '/appearance': { palette: null },
  '/reports/notifications': { items: [], total: 0 },
  '/seller/support/tickets': { items: [ticket], total: 1 },
  '/seller/support/unread': { items: [], total: 0 },
  '/admin/support/unread': { items: [], total: 0 },
  '/support/contacts': { phone: '02111111111' },
};
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    args: ['--disable-webgl'],
  });
  try {
    for (const [path, sel] of [
      ['/', '.silk-ambient[data-renderer]'],
      ['/plans/plus', '.plan-summary button:enabled'],
      ['/login', 'input[type=password]'],
      ['/app/ticket', '.support-ticket'],
      ['/app/products', '.row-item'],
      ['/admin', '.adm-kpi'],
      ['/support', 'a[href^="tel:"]'],
    ]) {
      let stats = [];
      for (let i = 0; i < 5; i++) {
        const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
        p.setDefaultTimeout(6000);
        await p.addInitScript(() => {
          if (location.pathname.startsWith('/app')) localStorage.setItem('forooshyar.token', 'test');
          if (location.pathname.startsWith('/admin')) localStorage.setItem('forooshyar.admin', 'test');
          window.lt = [];
          new PerformanceObserver((l) => l.getEntries().forEach((e) => lt.push(e.duration))).observe({
            type: 'longtask',
            buffered: true,
          });
        });
        await p.route('**/api/**', async (r) => {
          const key = new URL(r.request().url()).pathname.slice(4);
          if (map[key]) {
            await new Promise((a) => setTimeout(a, 180));
            await r.fulfill({ json: map[key] });
          } else await r.fulfill({ json: {}, status: 404 });
        });
        p.on('pageerror', (e) => console.log(e.message.slice(0, 120)));
        await p.goto((process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000') + path);
        await p.waitForFunction((s) => !!document.querySelector(s), sel);
        let data = await p.evaluate(() => ({ ready: performance.now() }));
        if (path === '/app/products') {
          await p.locator('.product-row-actions button').first().click();
          await p.waitForSelector('#edit-product');
          data.toggle = await p.evaluate(
            () =>
              new Promise((res) => {
                const s =
                    document.querySelector('#edit-product .switch-input') ||
                    [...document.querySelectorAll('#edit-product input[type=checkbox]')].pop(),
                  t = performance.now();
                s.click();
                function done() {
                  if (!s.checked || performance.now() - t > 1600) res(performance.now() - t);
                  else requestAnimationFrame(done);
                }
                requestAnimationFrame(done);
              }),
          );
        }
        if (path === '/plans/plus')
          Object.assign(
            data,
            await p.evaluate(
              () =>
                new Promise((resolve, reject) => {
                  const t = performance.now();
                  const choice = document.querySelectorAll('.plan-month')[1];
                  choice.click();
                  let selected;
                  requestAnimationFrame(function tick() {
                    const elapsed = performance.now() - t;
                    if (selected === undefined && choice.classList.contains('active')) selected = elapsed;
                    if (elapsed > 5000) return reject(new Error('Quote timed out'));
                    if (!document.querySelector('.plan-summary button:enabled')) requestAnimationFrame(tick);
                    else resolve({ quote: elapsed, selected });
                  });
                }),
            ),
          );
        await p.waitForTimeout(420);
        Object.assign(
          data,
          await p.evaluate(() => {
            let r = performance.getEntriesByType('resource');
            return {
              maxTask: Math.max(...lt, 0),
              js: r.filter((e) => e.initiatorType === 'script').reduce((n, e) => n + e.encodedBodySize, 0),
              api: r.filter((e) => e.name.includes('/api/')).length,
              ov: r.filter((e) => e.name.includes('admin/overview')).length,
              small: [...document.querySelectorAll('button,a,summary')].filter(
                (e) => e.offsetWidth && Math.min(e.offsetHeight, e.offsetWidth) < 44,
              ).length,
            };
          }),
        );
        const actions = {
          '/': ['.fy-options button:nth-of-type(2)', '.fy-options button:nth-of-type(2)[aria-pressed=true]'],
          '/login': ['.authx-tabs button:last-child', '#regPhone'],
          '/app/ticket': ['.support-head-actions button', '#new-ticket'],
        };
        if (actions[path]) {
          const [button, after] = actions[path];
          await p.locator(button).scrollIntoViewIfNeeded();
          data.feedback = await p.evaluate(
            ([selector, expected]) =>
              new Promise((resolve, reject) => {
                const start = performance.now();
                document.querySelector(selector).click();
                requestAnimationFrame(function tick() {
                  const ms = performance.now() - start;
                  if (ms > 4000) return reject(new Error('No response to ' + selector));
                  if (document.querySelector(expected)) resolve(ms);
                  else requestAnimationFrame(tick);
                });
              }),
            [button, after],
          );
        }
        stats.push(data);
        await p.close();
      }
      console.log(
        path,
        JSON.stringify(
          Object.fromEntries(
            Object.keys(stats[0]).map((k) => [k, Math.round(stats.map((s) => s[k]).sort((a, b) => a - b)[2])]),
          ),
        ),
      );
    }
  } finally {
    await browser.close();
  }
})();
