import { expect,test } from '@playwright/test';
import { defaultAppearance } from '../lib/appearance-palette';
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
