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
test('public support shows configured contact links and creates ticket with guest recovery key',async({page})=>{
 const ticket={id:'00000000-0000-4000-8000-000000000004',subject:'راهنمای خرید',category:'order',status:'OPEN',userUnread:false,adminUnread:true,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),messages:[{id:'m1',sender:'USER',body:'پیام تست',createdAt:new Date().toISOString()}]};
 await page.route('**/api/support/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/api/support/contacts')return route.fulfill({json:{phone:'02100000000',email:'support@example.invalid',telegram:'',instagram:'',hours:''}});
  if(path==='/api/support/tickets'&&route.request().method()==='POST'){
   expect(route.request().headers()['content-type']).toContain('multipart/form-data');return route.fulfill({json:{...ticket,token:'A'.repeat(43)}})
  }
  if(path.includes(ticket.id)){expect(route.request().headers()['x-ticket-access']).toBe('A'.repeat(43));return route.fulfill({json:ticket})}
  return route.fulfill({json:{message:'not found'},status:404});
 });
 await page.goto('/support');
 await expect(page.getByRole('link',{name:/ایمیل/})).toHaveAttribute('href','mailto:support@example.invalid');
 await page.getByRole('button',{name:'تیکت جدید',exact:true}).click();
 await page.locator('#new-ticket').getByLabel('عنوان').fill(ticket.subject);
 await page.locator('#new-ticket').getByLabel('دسته‌بندی').selectOption('order');
 await page.locator('#new-ticket').getByLabel('پیام',{exact:true}).fill('پیام تست');
 await page.getByRole('button',{name:'ثبت تیکت',exact:true}).click();
 await expect(page.getByText('کد خصوصی پیگیری تیکت را ذخیره کنید.')).toBeVisible();
 await expect(page.getByText('پیام تست',{exact:true})).toBeVisible();
});
