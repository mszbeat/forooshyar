import { silkSize, silkColor } from '../lib/silk-wave';
import { expect,test } from '@playwright/test';
import { contrast, navPrimary, defaultAppearance } from '../lib/appearance-palette';
test('large black footer and golden subscription ribbon only on home; login does not have footer',async({page})=>{
 await page.route('**/api/appearance',r=>r.fulfill({json:{palette:null}}));
 await page.goto('/');
 await expect(page.locator('.home-footer')).toHaveCount(1);
 await expect(page.locator('.sellora-upgrade').getByRole('link')).toHaveAttribute('href','#plans');
 await expect(page.locator('.home-footer')).toHaveCSS('background-image',/linear-gradient/);
 await page.goto('/login');
 await expect(page.locator('.site-footer')).toHaveCount(0);
 await page.goto('/support');
 await expect(page.locator('.site-footer')).toHaveCount(0);
});
test('admin can change primary color, preview and save; invalid contrast cannot be saved',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('forooshyar.admin','test-only'));
 let palette=defaultAppearance;
 await page.route('**/api/**',r=>{
  const path=new URL(r.request().url()).pathname;
  if(path==='/api/admin/auth/me')return r.fulfill({json:{id:'test',name:'مدیر',email:'admin@example.invalid'}});
  if(path==='/api/admin/appearance'&&r.request().method()==='PUT'){palette=r.request().postDataJSON();return r.fulfill({json:{palette}})}
  if(path==='/api/admin/appearance'||path==='/api/appearance')return r.fulfill({json:{palette}});
  if(path==='/api/admin/support/unread')return r.fulfill({json:{items:[],total:0}});
  return r.fulfill({json:{},status:404});
 });
 await page.goto('/admin/appearance');
 await page.getByRole('textbox',{name:'رنگ اصلی (کد هگز)'}).fill('#7957A5');
 await expect(page.locator('.sample-action')).toHaveCSS('background-color','rgb(121, 87, 165)');
 await page.getByRole('button',{name:'اعمال و ذخیره'}).click();
 expect(palette.dark.primary).toBe('#7957a5');
 await expect(page.locator('html')).toHaveCSS('--site-primary','#7957a5');
 await expect(page.locator('.site-footer')).toHaveCount(0);
 await page.getByRole('textbox',{name:'متن اصلی (کد هگز)'}).fill('#080809');
 await expect(page.getByRole('button',{name:'اعمال و ذخیره'})).toBeDisabled();
});

test('guest CTA has black readable text for any valid primary',()=>{
 for(const primary of ['#000000','#08747c','#ffffff','#ff0000','#7957a5']){
  expect(contrast(navPrimary(primary),'#000000')).toBeGreaterThanOrEqual(4.5);
 }
 expect(navPrimary('#ffffff')).toBe('#ffffff');
});
test('cloth is unblurred and pauses under reduced motion',async({page})=>{
 await page.route('**/api/appearance',r=>r.fulfill({json:{palette:null}}));
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto('/');
 const folds=page.locator('.silk-folds');
 await expect(folds).toHaveCount(1);
 await expect(page.locator('.silk-ambient')).toHaveAttribute('data-renderer',/gpu|fallback/);
 await expect(page.locator('html')).toHaveAttribute('data-motion-paused','true');
 await expect(page.locator('.silk-still-second')).toHaveCSS('animation-name','none');
 await expect(folds).toHaveCSS('filter','none');
 await expect(folds).toHaveCSS('animation-name','none');
 await expect(page.locator('.nav-start')).toHaveCSS('color','rgb(0, 0, 0)');
 expect(await page.locator('.sellora-upgrade').evaluate(el=>Boolean(el.compareDocumentPosition(document.querySelector('#features')!)&Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
});
test('saved support contacts appear in both landing footer and public contact page',async({page})=>{
 const contacts={phone:'+98 912 000 0000',email:'support@example.invalid',telegram:'https://t.me/sellora_example',instagram:'https://www.instagram.com/sellora_example/',hours:'شنبه تا چهارشنبه'};
 await page.route('**/api/support/contacts',r=>r.fulfill({json:contacts}));
 await page.route('**/api/appearance',r=>r.fulfill({json:{palette:null}}));
 await page.goto('/');
 await expect(page.locator('.home-footer a[href="mailto:support@example.invalid"]')).toBeVisible();
 await expect(page.locator('.home-footer a[href="tel:+989120000000"]')).toBeVisible();
 await page.locator('.home-footer').getByRole('link',{name:'تماس با ما',exact:true}).click();
 await expect(page).toHaveURL(/support\/?\?contact=1/);
 await expect(page.getByRole('heading',{name:'تماس با ما'})).toBeVisible();
 await expect(page.locator('a[href="mailto:support@example.invalid"]')).toBeVisible();
 await expect(page.locator('a[href="https://t.me/sellora_example"]')).toBeVisible();
 await expect(page.getByText('شنبه تا چهارشنبه')).toBeVisible();
});

test('legacy light preference cannot switch the dark-only site',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('forooshyar.theme','light'));
 await page.route('**/api/appearance',r=>r.fulfill({json:{palette:null}}));
 await page.goto('/');
 await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
 await expect(page.locator('.theme-toggle')).toHaveCount(0);
 await expect(page.locator('html')).toHaveCSS('--site-bg','#000000');
 await expect(page.locator('html')).toHaveCSS('--site-primary','#06b267');
});

test('admin contact edits save and refresh footer and explicit contact page',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('forooshyar.admin','test-only'));
 let contacts={phone:'',email:'',telegram:'',instagram:'',hours:''};
 await page.route('**/api/**',r=>{
  const path=new URL(r.request().url()).pathname;
  if(path==='/api/admin/auth/me')return r.fulfill({json:{id:'test',name:'مدیر',email:'admin@example.invalid'}});
  if(path==='/api/admin/support/contacts'&&r.request().method()==='PATCH'){
   contacts=r.request().postDataJSON();return r.fulfill({json:contacts});
  }
  if(path==='/api/admin/support/contacts'||path==='/api/support/contacts')return r.fulfill({json:contacts});
  if(path==='/api/appearance')return r.fulfill({json:{palette:null}});
  if(path==='/api/admin/support/unread')return r.fulfill({json:{items:[],total:0}});
  if(path==='/api/admin/support/legacy-count')return r.fulfill({json:{total:0}});
  if(path==='/api/admin/support/tickets')return r.fulfill({json:{items:[],total:0,unread:0,page:1}});
  return r.fulfill({json:{},status:404});
 });
 await page.goto('/admin/support');
 await page.getByRole('button',{name:'اطلاعات تماس',exact:true}).click();
 await page.locator('#support-contacts').getByLabel('شماره تماس').fill('۰۹۱۲۰۰۰۰۰۰۰');
 await page.locator('#support-contacts').getByLabel('ایمیل',{exact:true}).fill('help@example.invalid');
 await page.locator('#support-contacts').getByLabel('لینک تلگرام').fill('https://t.me/sellora_example');
 await page.getByRole('button',{name:'ذخیره',exact:true}).click();
 await expect(page.getByText('اطلاعات تماس ذخیره شد')).toBeVisible();
 expect(contacts.email).toBe('help@example.invalid');
 await page.goto('/');
 await expect(page.locator('.home-footer a[href="mailto:help@example.invalid"]')).toBeVisible();
 await expect(page.locator('.home-footer a[href="tel:09120000000"]')).toBeVisible();
 await page.goto('/support?contact=1');
 await expect(page.locator('a[href="mailto:help@example.invalid"]')).toBeVisible();
});
test('mobile cloth has bounded rendering and no live backdrop filter',async({page})=>{
 await page.goto('/');
 const cloth=page.locator('.silk-ambient');
 await expect(cloth).toHaveAttribute('data-renderer',/gpu|fallback/);
 const pixels=await cloth.locator('canvas:visible').first().evaluate(c=>(c as HTMLCanvasElement).width*(c as HTMLCanvasElement).height);
 expect(pixels).toBeLessThanOrEqual((page.viewportSize()?.width??1280)<=760?320000:1500000);
 if((page.viewportSize()?.width??1280)<=760)await expect(page.locator('.fy-header')).toHaveCSS('backdrop-filter','none');
});

test('silk field deforms over time while keeping a subdued dark palette',()=>{
 const palette={base:[0,0,0],surface:[10,10,10],accent:[6,178,103],text:[255,255,255]};
 const samples=Array.from({length:24},(_,i)=>silkColor(i/24,.5,0,palette));
 const next=Array.from({length:24},(_,i)=>silkColor(i/24,.5,2,palette));
 expect(samples).not.toEqual(next);
 expect(Math.max(...samples.flat(),...next.flat())).toBeLessThan(45);
 for(const [w,h,dpr,mobile] of [[1920,1080,2,false],[390,844,3,true]] as const){
  const size=silkSize(w,h,dpr,mobile);
  expect(size.width*size.height).toBeLessThanOrEqual(mobile?320000:1500000);
  expect(size.width).toBeGreaterThan(mobile?144:240);
  expect(Math.abs(size.width/size.height-w/h)).toBeLessThan(.02);
 }
});

test('signed-in landing primary CTA has black readable text',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('forooshyar.token','test-only'));
 await page.route('**/api/appearance',r=>r.fulfill({json:{palette:null}}));
 await page.goto('/');
 const cta=page.locator('.fy-header .fy-actions .btn.btn-primary');
 await expect(cta).toBeVisible();
 await expect(cta).toHaveCSS('color','rgb(0, 0, 0)');
});
