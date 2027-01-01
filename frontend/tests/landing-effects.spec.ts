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
  const distance = await page.locator('.story').evaluate(el => parseFloat(el.style.getPropertyValue('--run')));
  await move(Math.floor(distance * .96));
  await expect(page.locator('.art .done')).toBeVisible();
  await expect(nav).toHaveAttribute('data-compact','false');
  await move(distance + 50);
  await expect(nav).toHaveAttribute('data-compact','true');
  await move(distance + 45);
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
  await move(distance + 18);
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
    name:'طرح', id:String(i+1), slug:i === 0 ? 'free' : 'plan-'+i, monthlyPrice:i === 0 ? 0 : 990000, listMonthlyPrice:1290000,
    isPopular:i<2, tagline:'فروشگاه آزمایشی',
  }));
  await page.route('**/api/subscriptions/plans', async route => {await gate; await route.fulfill({json:plans})});
  await page.goto('/');
  await expect(page.locator('.tier-skeleton').first()).toBeVisible();
  resume();
  const tiers=page.locator('a.tier');
  await expect(tiers).toHaveCount(7);
  await expect(tiers.first()).toHaveCSS('background-image', 'none');
  await expect(tiers.first().locator('.foil')).toHaveCount(0);
  await expect(tiers.nth(1).locator('del')).toContainText('۱٬۲۹۰٬۰۰۰');
  await expect(tiers.nth(1).locator('canvas.foil')).toHaveCount(1);
  await expect(page.locator('canvas.foil')).toHaveCount(2);
  await expect(tiers.locator('canvas.foil')).toHaveCount(1);
  const foils = tiers.locator('span.foil i');
  await expect(foils).toHaveCount(plans.length - 2);
  const tones = await foils.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).backgroundImage));
  expect(tones).not.toContain('none');
  expect(new Set(tones).size).toBe(tones.length);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await foils.last().scrollIntoViewIfNeeded();
  await expect(foils.last()).toHaveCSS('animation-name','foil-drift');
  await expect(foils.last()).toHaveCSS('animation-play-state','running');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(foils.last()).toHaveCSS('animation-name','none');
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
  const top = await lamp.evaluate(el => el.getBoundingClientRect().top);
  await page.locator('.page').evaluate(el => el.style.minHeight='220vh');
  await page.evaluate(() => scrollTo({top:400,behavior:'instant'}));
  expect(await page.evaluate(()=>scrollY)).toBeGreaterThan(300);
  expect(await lamp.evaluate(el => el.getBoundingClientRect().top)).toBeCloseTo(top);
  const toggle=page.locator(isMobile?'#nav-toggle':'#nav-collapse');
  await toggle.click();
  await expect(page.locator(isMobile?'.sidebar.open':'.shell.collapsed')).toBeVisible();
  const stats=await lamp.evaluate(el=>{
    document.body.click();
    document.body.click();
    const animations=el.getAnimations();
    const sparks = document.querySelector('.lamp-sparks')!;
    return [animations.length,animations[0].effect?.getTiming().duration,
      sparks.getAnimations({subtree:true}).length === sparks.childElementCount && sparks.childElementCount > 0];
  });
  expect(stats).toEqual([1,1000,true]);
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(lamp).toHaveAttribute('data-active','false');
  await expect.poll(()=>lamp.evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0);
  await expect.poll(()=>page.locator('.lamp-sparks').evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0);
});

test('short screens keep hero and header in place until the order is confirmed', async ({page,isMobile}) => {
  await page.route('**/api/**',route=>route.fulfill({json:[]}));
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.setViewportSize(isMobile ? {width:360,height:640} : {width:1366,height:650});
  await page.goto('/');
  const story = page.locator('.story');
  await expect(story).toHaveAttribute('style',/--run/);
  const distance = await story.evaluate(el => parseFloat(el.style.getPropertyValue('--run')));
  const heading = page.locator('#headline');
  const start = await heading.evaluate(el => el.getBoundingClientRect().top);
  for (const fraction of [.1,.55,.96]) {
    await page.evaluate(y=>scrollTo({top:y,behavior:'instant'}),Math.round(fraction*distance));
    await expect(page.locator('.home-nav')).toHaveAttribute('data-compact','false');
    expect(await heading.evaluate(el=>el.getBoundingClientRect().top)).toBeCloseTo(start);
    expect(await page.locator('.pin').evaluate(el=>el.getBoundingClientRect().top)).toBe(0);
  }
  await expect(page.locator('.art .done')).toBeInViewport({ratio:1});
  await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
  await expect(page.locator('.art .done')).toBeHidden();
});

test('theme choices respond across the full width over the dashboard', async ({page,isMobile})=>{
  await page.addInitScript(()=>localStorage.setItem('forooshyar.token','test-only'));
  await page.route('**/api/**',r=>r.fulfill({json:r.request().url().endsWith('/products')?[]:{items:[],total:0}}));
  await page.goto('/app/products');
  await page.locator(isMobile ? '#nav-toggle' : '#nav-collapse').click();
  await expect(page.locator(isMobile ? '.sidebar.open' : '.shell.collapsed')).toBeVisible();
  for (const [label,mode,fraction] of [['دارک','dark',.08],['روشن','light',.5],['تم دستگاه','system',.92]] as const) {
    await page.locator('.theme-picker .nav-item').click();
    const item = page.locator('#theme-options').getByRole('button',{name:label,exact:true});
    await item.click({position:{x:Math.floor(await item.evaluate(el=>el.clientWidth)*fraction),y:22}});
    await expect(page.locator('html')).toHaveAttribute('data-mode',mode);
    await expect(page.locator('#theme-options')).toBeHidden();
  }
});

test('scrolling advances the order without pausing visible decorative motion', async ({page}) => {
  await page.route('**/api/**', route => route.fulfill({ json: [] }));
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const story = page.locator('.story');
  await expect(story).toHaveAttribute('style', /--run/);
  const state = await story.evaluate(async el => {
    const distance = parseFloat(el.style.getPropertyValue('--run'));
    const wash = document.querySelector<HTMLElement>('.ambient-wash')!;
    const haze = wash.querySelector('i')!;
    for (let step = 1; step <= 12; step++) {
      scrollTo({ top: Math.round(distance * .96 * step / 12), behavior: 'instant' });
      await new Promise(requestAnimationFrame);
    }
    await new Promise(requestAnimationFrame);
    return {
      motion: getComputedStyle(haze).animationPlayState,
      bounded: wash.offsetHeight <= innerHeight,
      confirmed: el.querySelector('.art')!.classList.contains('complete'),
    };
  });
  expect(state).toEqual({ motion: 'running', bounded: true, confirmed: true });
  await expect(page.locator('.home-nav')).toHaveAttribute('data-compact', 'false');
  await page.locator('#features').evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
  const haze = page.locator('.ambient-wash i');
  await expect(haze).toHaveCSS('animation-name', 'slow-wash');
  const moved = await haze.evaluate(async el => {
    const animation = el.getAnimations()[0];
    const start = Number(animation.currentTime);
    for (let i = 0; i < 16; i++) {
      scrollBy({ top: 5, behavior: 'instant' });
      await new Promise(requestAnimationFrame);
      if (animation.playState !== 'running') return false;
    }
    return Number(animation.currentTime) > start;
  });
  expect(moved).toBe(true);
});

test('each keystroke or mobile edit sparks once without pulsing the lamp', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('forooshyar.token', 'test-only'));
  await page.route('**/api/**', route => route.fulfill({
    json: route.request().url().endsWith('/products') ? [] : {items: [], total: 0},
  }));
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/app/products');
  const lamp = page.locator('.panel-lamp');
  const sparks = page.locator('.lamp-sparks');
  const input = page.getByRole('textbox', { name: 'جستجوی محصول' });
  await expect(lamp).toHaveAttribute('data-active', 'true');
  await input.focus();
  const result = await input.evaluate(field => {
    const bar = document.querySelector('.lamp-sparks')!;
    const animations = () => bar.getAnimations({subtree:true});
    const bursts: number[] = [];
    let previous = animations();
    const record = () => {
      const current = animations();
      bursts.push(current.filter(animation => !previous.includes(animation)).length);
      previous = current;
    };
    for (let i = 0; i < 30; i++) {
      const key = i % 2 ? 'ک' : 'Backspace';
      const keyboard = i < 15;
      if (keyboard) field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: key === 'ک' ? 'insertText' : 'deleteContentBackward' }));
      if (keyboard) field.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
      record();
    }
    return { bursts, active: previous.length, capacity: bar.childElementCount };
  });
  expect(result.bursts).toEqual(Array(30).fill(5));
  expect(result.active).toBeLessThanOrEqual(result.capacity);
  await input.fill('کیف مشکی');
  await expect(input).toHaveValue('کیف مشکی');
  expect(await lamp.evaluate(el => el.getAnimations().length)).toBe(0);
  await expect.poll(() => sparks.evaluate(el => el.getAnimations({subtree:true}).length)).toBe(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(lamp).toHaveAttribute('data-active', 'false');
  await input.fill('کالا');
  expect(await sparks.evaluate(el => el.getAnimations({subtree:true}).length)).toBe(0);
});

test('collapsed seller navigation fits the icon and focus ring without horizontal scrolling', async ({page}) => {
  await page.addInitScript(() => {
    localStorage.setItem('forooshyar.token', 'test-only');
    localStorage.setItem('forooshyar.sidebarCollapsed', '1');
  });
  await page.route('**/api/**', route => route.fulfill({
    json: route.request().url().endsWith('/products') ? [] : {items: [], total: 0},
  }));
  await page.setViewportSize({width: 1280, height: 900});
  await page.goto('/app/products');
  const nav = page.locator('.shell.collapsed .sidebar-nav');
  const settings = nav.locator('a[href="/app/settings"]');
  await expect(settings).toBeVisible();
  for (const height of [900, 600]) {
    await page.setViewportSize({width: 1280, height});
    await settings.focus();
    await settings.scrollIntoViewIfNeeded();
    await expect.poll(() => nav.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
    await expect(settings).toBeInViewport({ratio: 1});
    const result = await settings.evaluate(el => {
      const item = el.getBoundingClientRect();
      const svg = el.querySelector('svg')!.getBoundingClientRect();
      return item.width >= 44 && item.height >= 44 && svg.left > item.left && svg.right < item.right;
    });
    expect(result).toBe(true);
    if (height === 600) expect(await nav.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  }
});

test('hero title spans the columns with RTL copy right and the order on the left', async ({page}) => {
  await page.route('**/api/**', route => route.fulfill({ json: [] }));
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await expect(page.locator('.story')).toHaveAttribute('style', /--run/);
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [[1440,900], [768,1024], [844,390], [360,640]]) {
    await page.setViewportSize({width,height});
    const layout = await page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const title = box('#headline'), copy = box('.copy'), art = box('.art');
      const globe = box('.hero-sphere'), pin = box('.pin');
      return {
        globeAligned: Math.abs(globe.left - pin.left) < 1 && Math.abs(globe.right - pin.right) < 1 &&
          Math.abs(globe.bottom - pin.bottom) < 1,
        centered: Math.abs((title.left + title.right - document.documentElement.clientWidth) / 2) < 1,
        titleAbove: title.bottom <= Math.min(copy.top, art.top) + 1,
        split: Math.max(art.right, box('.incoming').right) <= copy.left,
        stacked: copy.bottom <= art.top,
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });
    expect(layout).toEqual({globeAligned:true, centered:true, titleAbove:true, split:width !== 360, stacked:width === 360, overflow:false});
  }
});
