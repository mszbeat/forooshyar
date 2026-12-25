import {expect,test} from '@playwright/test';
const pid='00000000-0000-4000-8000-000000000001';
const product={id:pid,title:'هودی تست',active:true,category:'پوشاک',description:'',variants:[{id:'sample',productId:pid,price:999,stock:5,active:true,size:'M',color:'مشکی'}]};
test('seller sees fixed price preview and submits exact integer amount; no horizontal overflow',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('forooshyar.token','test-only'));
 let saved:any;
 await page.route('**/api/**',async(route)=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/api/shop')return route.fulfill({json:{id:'test',name:'فروشگاه آزمایشی'}});
  if(path==='/api/products')return route.fulfill({json:[product]});
  if(path==='/api/product-discounts'){
   if(route.request().method()==='POST'){saved=route.request().postDataJSON();return route.fulfill({json:{id:'test',...saved}})}
   return route.fulfill({json:saved?[{id:'test',...saved,_count:{uses:0}}]:[]});
  }
  if(path==='/api/reports/notifications')return route.fulfill({json:{items:[],total:0}});
  if(path.startsWith('/api/seller/support'))return route.fulfill({json:{items:[],total:0,unread:0,page:1}});
  return route.fulfill({json:{},status:404});
 });
 await page.goto('/app/discounts');
 await page.getByRole('button',{name:'کد جدید'}).click();
 const form=page.locator('#discount-form');
 await form.getByLabel('کد تخفیف',{exact:true}).fill('EXACT');
 await form.getByLabel('نوع تخفیف').selectOption('FINAL_PRICE');
 await form.getByLabel(/قیمت نهایی \(تومان\)/).fill('743');
 await expect(form.locator('.feature-preview')).toContainText('۷۴۳ تومان');
 await expect(form.locator('.feature-preview')).toContainText('۲۶٪');
 await page.getByRole('button',{name:'ذخیره کد'}).click();
 await expect(page.getByText('EXACT',{exact:true})).toBeVisible();
 expect(saved.finalPrices[pid]).toBe(743);
 expect(saved.percent).toBeNull();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
});
test('public support shows contact links and requires login before a ticket can be created',async({page})=>{
 await page.route('**/api/support/contacts',route=>route.fulfill({json:{phone:'02100000000',email:'support@example.invalid',telegram:'',instagram:'',hours:''}}));
 await page.goto('/support');
 await expect(page.getByRole('link',{name:/ایمیل/})).toHaveAttribute('href','mailto:support@example.invalid');
 await expect(page.getByText('بازیابی تیکت قبلی')).toHaveCount(0);
 await expect(page.getByRole('link',{name:/ورود و گفت‌وگو/})).toHaveAttribute('href','/login?next=%2Fapp%2Fticket');
 await page.getByRole('link',{name:/ورود و گفت‌وگو/}).click();
 await expect(page).toHaveURL(/login\?next=%2Fapp%2Fticket/);
});

test('admin login card and footer fit the desktop/mobile viewport; temporary-password route works',async({page})=>{
 await page.route('**/api/admin/auth/login',route=>route.fulfill({json:{accessToken:'test-only',mustChangePassword:true}}));
 await page.route('**/api/admin/auth/password',route=>route.fulfill({json:{ok:true}}));
 await page.goto('/admin/login');
 await expect(page.locator('.adm-login-card')).toBeVisible();
 const bounds=await page.evaluate(()=>{const card=document.querySelector('.adm-login-card')!.getBoundingClientRect(), footer=document.querySelector('.site-footer')!.getBoundingClientRect();return card.left>=0 && card.right<=innerWidth+1&&footer.bottom<=innerHeight+2&&document.documentElement.scrollWidth<=innerWidth+1});
 expect(bounds).toBe(true);
 await page.getByLabel('ایمیل ادمین').fill('admin@example.invalid');await page.getByLabel('رمز عبور',{exact:true}).fill('temporary1234');
 await page.getByRole('button',{name:'ورود به اتاق کنترل',exact:true}).click();
 await expect(page.getByRole('heading',{name:'رمز تازه انتخاب کنید'})).toBeVisible();
 await expect(page.getByLabel('رمز فعلی (موقت)')).toHaveValue('temporary1234');
});
