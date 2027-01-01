import { expect, test } from '@playwright/test';
import { activePalette, defaults } from '../lib/appearance-palette';

test('compact navigation has hysteresis and can be reopened and dismissed', async ({page}) => {
  await page.emulateMedia({ reducedMotion:'no-preference' });
  await page.route('**/api/**', route => route.fulfill({ json: [] }));
  await page.goto('/');
  const nav = page.locator('.home-nav');
  const menu = nav.locator('.menu');
  const move = (top:number) => page.evaluate(top => scrollTo({top, behavior:'instant'}), top);
  await expect(page.locator('.story')).toHaveAttribute('style', /--run/);
  await move(200);
  await expect(nav).toHaveAttribute('data-compact','true');
  await move(195);
  await expect(nav).toHaveAttribute('data-compact','true');
  await menu.click();
  await expect(nav.locator('nav')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await expect(nav.locator('nav')).toBeHidden();
  await menu.click();
  await menu.click();
  await expect(nav.locator('nav')).toBeHidden();
  await menu.click();
  await page.mouse.click(10,420);
  await expect(nav.locator('nav')).toBeHidden();
  await move(140);
  await expect(nav).toHaveAttribute('data-compact','false');
});

test('robot light follows published colors and the story fades before the sampler',async ({page}) => {
  const appearance = activePalette({...defaults,selected:'coral'});
  await page.route('**/api/appearance', r => r.fulfill({json:{palette:appearance}}));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-preset','coral');
  const tint = page.locator('.robot-tint');
  const color = () => tint.evaluate(node => getComputedStyle(node).floodColor);
  const old = await color();
  await page.evaluate(() => document.documentElement.style.setProperty('--site-primary','#2874ff'));
  await expect.poll(color).not.toBe(old);
  await expect(page.locator('.art .robot')).toHaveCSS('filter',/robot-light/);
  const gap = await page.evaluate(() => document.querySelector('#features')!.getBoundingClientRect().top -
    document.querySelector('.story')!.getBoundingClientRect().bottom);
  expect(gap).toBeGreaterThanOrEqual(70);
});

test('skeletons resolve to a fluid set of plans with one live featured foil', async ({page,isMobile}) => {
  let resume!: () => void;
  const gate = new Promise<void>(resolve => {resume=resolve});
  const plans = Array.from({length:7},(_,i) => ({
    name:'طرح', id:String(i+1), slug:'plan-'+i, monthlyPrice:990000, listMonthlyPrice:1290000,
    isPopular:i<2, tagline:'فروشگاه آزمایشی',
  }));
  await page.route('**/api/subscriptions/plans', async route => {await gate; await route.fulfill({json:plans})});
  await page.goto('/');
  await expect(page.locator('.tier-skeleton').first()).toBeVisible();
  resume();
  const tiers=page.locator('a.tier');
  await expect(tiers).toHaveCount(7);
  await expect(tiers.first().locator('del')).toContainText('۱٬۲۹۰٬۰۰۰');
  await expect(page.locator('canvas.foil')).toHaveCount(2);
  const layout=await tiers.evaluateAll(links => links.map(link=>({top:link.getBoundingClientRect().top,
    background:getComputedStyle(link).backgroundImage,overflow:link.scrollWidth-link.clientWidth})));
  expect(new Set(layout.map(row=>row.background)).size).toBe(plans.length);
  expect(layout.every(row=>row.overflow<=1)).toBe(true);
  expect(layout[1].top > layout[0].top).toBe(isMobile);
});

test('panel controls trigger a single lamp pulse without interfering with navigation',async ({page,isMobile}) => {
  await page.addInitScript(()=>localStorage.setItem('forooshyar.token','test-only'));
  await page.route('**/api/**',r=>r.fulfill({json:r.request().url().endsWith('/products')?[]:{items:[],total:0}}));
  await page.goto('/app/products');
  const lamp=page.locator('.panel-lamp');
  await expect(lamp).toHaveAttribute('data-active','true');
  const toggle=page.locator(isMobile?'#nav-toggle':'#nav-collapse');
  await toggle.click();
  await expect(page.locator(isMobile?'.sidebar.open':'.shell.collapsed')).toBeVisible();
  const stats=await lamp.evaluate(el=>{
    document.body.click();
    document.body.click();
    const animations=el.getAnimations();
    return [animations.length,animations[0].effect?.getTiming().duration];
  });
  expect(stats).toEqual([1,1000]);
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(lamp).toHaveAttribute('data-active','false');
  await expect.poll(()=>lamp.evaluate(el=>el.getAnimations().length)).toBe(0);
});
