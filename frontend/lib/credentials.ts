import { z } from 'zod';

/** اعتبارسنجی سمت کلاینت؛ پیام‌ها فارسی و برای کاربر نهایی نوشته شده‌اند. */
export const loginSchema = z.object({
  email: z.string().trim().email('ایمیل معتبر وارد کنید.'),
  password: z.string().min(10, 'رمز عبور باید دست‌کم ۱۰ کاراکتر باشد.').max(128),
});
export const registerSchema = z.object({
  shopName: z.string().trim().min(2, 'نام فروشگاه را وارد کنید.').max(200),
  email: z.string().trim().email('ایمیل معتبر وارد کنید.'),
  password: z.string().min(10, 'رمز عبور باید دست‌کم ۱۰ کاراکتر باشد.').max(128),
  terms: z.literal(true, { error: 'برای ساخت فروشگاه باید شرایط استفاده را بپذیرید.' }),
});
