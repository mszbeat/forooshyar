'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import Link from 'next/link';
import { BrandLogo } from '@/components/brand-logo';
import { useRouter } from 'next/navigation';
import { z } from 'zod';

import { useAuth } from '@/lib/auth';
import { ApiError } from '@/lib/api';
import { request } from '@/lib/api';
import { Field, Spinner, useToast } from '@/components/ui';
import { ThemeToggle } from '@/components/theme';
import {
  IconAlertCircle,
  IconArrowLeft,
  IconCheck,
  IconCheckCircle,
  IconEye,
  IconLogo,
  IconShield,
} from '@/components/icons';

/** اعتبارسنجی سمت کلاینت؛ پیام‌ها فارسی و برای کاربر نهایی نوشته شده‌اند. */
const loginSchema = z.object({
  email: z.string().trim().email('ایمیل معتبر وارد کنید.'),
  password: z.string().min(10, 'رمز عبور باید دست‌کم ۱۰ کاراکتر باشد.').max(128),
});
const registerSchema = z.object({
  shopName: z.string().trim().min(2, 'نام فروشگاه را وارد کنید.').max(200),
  email: z.string().trim().email('ایمیل معتبر وارد کنید.'),
  password: z.string().min(10, 'رمز عبور باید دست‌کم ۱۰ کاراکتر باشد.').max(128),
  terms: z.literal(true, { error: 'برای ساخت فروشگاه باید شرایط استفاده را بپذیرید.' }),
});

/** مقصد بعد از ورود؛ فقط مسیرهای داخلی مجاز است (جلوگیری از open-redirect). */
function safeNext(): string {
  if (typeof window === 'undefined') return '/app';
  const next = new URLSearchParams(window.location.search).get('next');
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/app';
}

function asciiDigits(text: string) {
  return text.replace(/[۰-۹٠-٩]/g, (d) => String(d.charCodeAt(0) % 16));
}

export default function LoginPage() {
  const router = useRouter();
  const { login, loginOtp, register, token, ready } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // پیام موفقیت (مثل «کد ارسال شد») جدا از خطا نگه داشته می‌شود تا با
  // استایل سبز/اطلاع نمایش داده شود، نه بنر قرمز خطا.
  const [notice, setNotice] = useState('');
  const [remember, setRemember] = useState(false);
  const [loginMethod, setLoginMethod] = useState<'password' | 'otp'>('password');
  const [otpPhone, setOtpPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  // ثبت‌نام با شماره موبایل (OTP): اختیاری ولی توصیه‌شده — شماره برای پیامک
  // خوش‌آمد و اعلان سفارش استفاده می‌شود.
  const [regPhone, setRegPhone] = useState('');
  const [regCode, setRegCode] = useState('');
  const [regOtpSent, setRegOtpSent] = useState(false);
  const [regOtpVerified, setRegOtpVerified] = useState(false);
  const [values, setValues] = useState({ shopName: '', email: '', password: '' });
  const [terms, setTerms] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  // نمایش/پنهان‌سازی رمز؛ همان الگوی صفحهٔ ادمین تا رفتار کل سایت یکسان باشد.
  const [reveal, setReveal] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);

  // لینک‌های بیرونی (?mode=register) و ایمیل به‌خاطر‌سپرده‌شده.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('mode') === 'register') setMode('register');
    const saved = window.localStorage.getItem('forooshyar.rememberedEmail');
    if (saved) {
      setValues((previous) => ({ ...previous, email: saved }));
      setRemember(true);
    }
    // دکمه‌های برگشت/جلو مرورگر هم حالت را همگام نگه می‌دارد.
    const onPop = () => {
      const next =
        new URLSearchParams(window.location.search).get('mode') === 'register' ? 'register' : 'login';
      setMode(next);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (ready && token) router.replace(safeNext());
  }, [ready, token, router]);

  const set = (key: keyof typeof values) => (event: { target: { value: string } }) => {
    setValues((previous) => ({ ...previous, [key]: event.target.value }));
    setFieldErrors((previous) => ({ ...previous, [key]: '' }));
  };

  function switchMode(next: 'login' | 'register') {
    if (next === mode) return;
    setMode(next);
    setReveal(false);
    setError('');
    setNotice('');
    setFieldErrors({});
    setTerms(false);
    setValues((previous) => ({ ...previous, shopName: '', password: '' }));
    // حالت در URL هم ثبت می‌شود تا رفرش/اشتراک‌گذاری همان حالت را بدهد.
    const params = new URLSearchParams(window.location.search);
    if (next === 'register') params.set('mode', 'register');
    else params.delete('mode');
    const query = params.toString();
    router.replace(query ? `/login?${query}` : '/login', { scroll: false });
    window.setTimeout(() => emailRef.current?.focus(), 240);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    // اعتبارسنجی قبل از ارسال؛ خطاها زیر هر فیلد نمایش داده می‌شوند.
    if (mode === 'login' && loginMethod === 'otp') {
      if (!/^\d{10,11}$/.test(otpPhone.trim())) {
        setError('شماره موبایل معتبر وارد کنید.');
        return;
      }
      if (otpCode.trim().length !== 6) {
        setError('کد ۶ رقمی را کامل وارد کنید.');
        return;
      }
    } else if (mode === 'register') {
      const parsed = registerSchema.safeParse({ ...values, terms });
      if (!parsed.success) {
        const errors: Record<string, string> = {};
        for (const issue of parsed.error.issues) {
          const key = String(issue.path[0] ?? 'form');
          if (!errors[key]) errors[key] = issue.message;
        }
        setFieldErrors(errors);
        return;
      }
      // اگر شماره وارد شده، کد باید تأیید شده باشد.
      if (regPhone.trim() && !regOtpVerified) {
        setError('شماره موبایل را با کد یک‌بارمصرف تأیید کنید یا شماره را خالی بگذارید.');
        return;
      }
    } else {
      const parsed = loginSchema.safeParse(values);
      if (!parsed.success) {
        const errors: Record<string, string> = {};
        for (const issue of parsed.error.issues) {
          const key = String(issue.path[0] ?? 'form');
          if (!errors[key]) errors[key] = issue.message;
        }
        setFieldErrors(errors);
        return;
      }
    }
    setBusy(true);
    try {
      if (mode === 'login' && loginMethod === 'otp') {
        await loginOtp(otpPhone, otpCode);
        router.replace(safeNext());
        return;
      }
      if (mode === 'register') {
        await register(
          values.email.trim(),
          values.password,
          values.shopName.trim(),
          regPhone.trim() || undefined,
          regPhone.trim() ? regCode.trim() : undefined,
        );
        toast.success('فروشگاه شما ساخته شد', 'حالا کاتالوگ را کامل کنید تا پاسخ خودکار آماده شود.');
      } else {
        await login(values.email.trim(), values.password);
      }
      if (remember) window.localStorage.setItem('forooshyar.rememberedEmail', values.email.trim());
      else window.localStorage.removeItem('forooshyar.rememberedEmail');
      router.replace(safeNext());
    } catch (problem) {
      const message =
        problem instanceof ApiError
          ? problem.status === 401
            ? 'ایمیل یا رمز عبور درست نیست.'
            : problem.status === 409
              ? 'این ایمیل قبلاً ثبت شده است. وارد شوید یا ایمیل دیگری بگذارید.'
              : problem.message
          : 'ارتباط با سرور برقرار نشد. اتصال شبکه را بررسی کنید.';
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  const isRegister = mode === 'register';

  return (
    <div className={`authx ${isRegister ? 'register' : 'login'}`}>
      <div className="authx-page-tools">
        <Link href="/" className="authx-home" aria-label="رفتن به صفحهٔ اصلی سایت">
          <BrandLogo size={29} />
          <span>فروش‌یار</span>
        </Link>
        <ThemeToggle />
      </div>
      <aside className="authx-visual">
        <img alt="" src="/brand/yar.webp" width="420" height="420" />
        <h2>{isRegister ? 'دستیار فروشگاهتان را بسازید' : 'به فروش‌یار خوش آمدید'}</h2>
        <p>گفت‌وگو، سفارش و موجودی فروشگاه را یک‌جا مدیریت کنید.</p>
      </aside>

      <div className="authx-form-side">
        <div className="authx-form-card">
          <div className="authx-tabs" role="tablist" aria-label="ورود یا ثبت‌نام">
            <button type="button" role="tab" aria-selected={!isRegister} onClick={() => switchMode('login')}>
              ورود
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isRegister}
              onClick={() => switchMode('register')}
            >
              ثبت‌نام
            </button>
          </div>

          <div className="authx-pane" key={mode}>
            <div className="authx-head">
              <h1>{isRegister ? 'ساخت حساب فروشنده' : 'ورود به پنل فروشنده'}</h1>
              <p>
                {isRegister
                  ? 'نام فروشگاه همان چیزی است که مشتری در پاسخ‌ها می‌بیند. بعد از ساخت، محصول اضافه کنید.'
                  : 'برای مدیریت کاتالوگ، موجودی و پاسخ‌های خودکار وارد شوید.'}
              </p>
            </div>

            {error && (
              <div className="alert alert-error" role="alert" style={{ marginTop: 18 }}>
                <IconAlertCircle />
                <span>{error}</span>
              </div>
            )}

            {notice && !error && (
              <div className="alert alert-info" role="status" style={{ marginTop: 18 }}>
                <IconCheckCircle />
                <span>{notice}</span>
              </div>
            )}

            <form className="authx-form" onSubmit={submit} noValidate={false}>
              {isRegister && (
                <Field
                  label="نام فروشگاه"
                  required
                  htmlFor="shopName"
                  hint="همین نام در پاسخ خودکار خطاب به مشتری استفاده می‌شود."
                  error={fieldErrors.shopName}
                >
                  <input
                    id="shopName"
                    className="input"
                    name="shopName"
                    required
                    maxLength={200}
                    placeholder="مثلاً بوتیک نیلا"
                    value={values.shopName}
                    onChange={set('shopName')}
                    autoComplete="organization"
                    aria-invalid={Boolean(fieldErrors.shopName)}
                  />
                </Field>
              )}

              {!isRegister && (
                <div className="authx-methods">
                  <button
                    type="button"
                    aria-pressed={loginMethod === 'password'}
                    onClick={() => {
                      setLoginMethod('password');
                      setError('');
                      setNotice('');
                    }}
                  >
                    ورود با ایمیل و رمز
                  </button>
                  <button
                    type="button"
                    aria-pressed={loginMethod === 'otp'}
                    onClick={() => {
                      setLoginMethod('otp');
                      setError('');
                      setNotice('');
                    }}
                  >
                    ورود با کد یک‌بارمصرف
                  </button>
                </div>
              )}
              {!isRegister && loginMethod === 'otp' ? (
                <>
                  <Field
                    label="شماره موبایل تأییدشده"
                    required
                    htmlFor="otpPhone"
                    hint="کد فقط به شماره‌ای ارسال می‌شود که در حساب شما تأیید شده باشد. اگر پیامک نیامد، با ایمیل وارد شوید و از بخش «تنظیمات» شماره را تأیید کنید."
                  >
                    <input
                      id="otpPhone"
                      className="input input-ltr"
                      dir="ltr"
                      value={otpPhone}
                      inputMode="tel"
                      onChange={(e) => {
                        setOtpPhone(asciiDigits(e.target.value));
                        setOtpSent(false);
                        setOtpCode('');
                        setNotice('');
                      }}
                      placeholder="09123456789"
                    />
                  </Field>
                  {otpSent && (
                    <Field label="کد یک‌بارمصرف" required htmlFor="otpCode">
                      <input
                        id="otpCode"
                        className="input input-ltr"
                        dir="ltr"
                        inputMode="numeric"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(asciiDigits(e.target.value))}
                      />
                    </Field>
                  )}
                  {!otpSent && (
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={busy || !otpPhone}
                      onClick={async () => {
                        setBusy(true);
                        setError('');
                        try {
                          await request('/auth/otp/request', {
                            method: 'POST',
                            body: { phone: otpPhone },
                            auth: false,
                          });
                          setOtpSent(true);
                          setNotice(
                            'اگر شماره در حساب شما تأیید شده باشد، کد ارسال شد. پیامک ممکن است چند دقیقه طول بکشد.',
                          );
                        } catch (e) {
                          setError(e instanceof Error ? e.message : 'درخواست کد انجام نشد.');
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      ارسال کد
                    </button>
                  )}
                  {otpSent && (
                    <button
                      type="button"
                      className="authx-link"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        setError('');
                        try {
                          await request('/auth/otp/request', {
                            method: 'POST',
                            body: { phone: otpPhone },
                            auth: false,
                          });
                          setNotice('کد جدید ارسال شد.');
                        } catch (e) {
                          setError(e instanceof Error ? e.message : 'درخواست کد انجام نشد.');
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      ارسال دوبارهٔ کد
                    </button>
                  )}
                </>
              ) : (
                <>
                  <Field label="ایمیل" required htmlFor="email" error={fieldErrors.email}>
                    <input
                      id="email"
                      ref={emailRef}
                      className="input input-ltr"
                      name="email"
                      type="email"
                      required
                      placeholder="you@shop.ir"
                      value={values.email}
                      onChange={set('email')}
                      autoComplete="username"
                      dir="ltr"
                      aria-invalid={Boolean(fieldErrors.email)}
                    />
                  </Field>

                  <Field
                    label="رمز عبور"
                    required
                    htmlFor="password"
                    hint={isRegister ? 'حداقل ۱۰ کاراکتر؛ ترکیب حرف و رقم امن‌تر است.' : undefined}
                    error={fieldErrors.password}
                  >
                    <div className="input-wrap">
                      <input
                        id="password"
                        className="input input-ltr"
                        name="password"
                        type={reveal ? 'text' : 'password'}
                        required
                        minLength={10}
                        maxLength={128}
                        placeholder="••••••••••"
                        value={values.password}
                        onChange={set('password')}
                        autoComplete={isRegister ? 'new-password' : 'current-password'}
                        dir="ltr"
                      />
                      <button
                        type="button"
                        className="input-reveal"
                        onClick={() => setReveal((value) => !value)}
                        aria-label={reveal ? 'پنهان‌کردن رمز' : 'نمایش رمز'}
                        aria-pressed={reveal}
                        title={reveal ? 'پنهان‌کردن رمز' : 'نمایش رمز'}
                      >
                        <IconEye size={17} />
                      </button>
                    </div>
                  </Field>
                </>
              )}

              {isRegister && (
                <div style={{ display: 'grid', gap: 10 }}>
                  <Field
                    label="شماره موبایل (اختیاری)"
                    htmlFor="regPhone"
                    hint="برای پیامک خوش‌آمد و اعلان سفارش؛ با کد یک‌بارمصرف تأیید می‌شود."
                  >
                    <input
                      id="regPhone"
                      className="input input-ltr"
                      dir="ltr"
                      inputMode="tel"
                      placeholder="09123456789"
                      value={regPhone}
                      onChange={(e) => {
                        setRegPhone(asciiDigits(e.target.value));
                        setRegOtpVerified(false);
                        setRegOtpSent(false);
                      }}
                    />
                  </Field>
                  {regPhone.trim() && (
                    <>
                      {regOtpSent && (
                        <Field label="کد یک‌بارمصرف" htmlFor="regCode">
                          <input
                            id="regCode"
                            className="input input-ltr"
                            dir="ltr"
                            inputMode="numeric"
                            maxLength={6}
                            value={regCode}
                            onChange={(e) => {
                              setRegCode(asciiDigits(e.target.value));
                              setRegOtpVerified(false);
                            }}
                          />
                        </Field>
                      )}
                      <div className="row">
                        {!regOtpSent && (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await request('/auth/register/otp/request', {
                                  method: 'POST',
                                  body: { phone: regPhone },
                                  auth: false,
                                });
                                setRegOtpSent(true);
                                setError('');
                              } catch (e) {
                                setError(e instanceof Error ? e.message : 'درخواست کد انجام نشد.');
                              } finally {
                                setBusy(false);
                              }
                            }}
                          >
                            ارسال کد
                          </button>
                        )}
                        {regOtpSent && !regOtpVerified && (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={busy || regCode.length !== 6}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await request('/auth/register/otp/verify', {
                                  method: 'POST',
                                  body: { phone: regPhone, code: regCode },
                                  auth: false,
                                });
                                setRegOtpVerified(true);
                                setError('');
                              } catch (e) {
                                setError(e instanceof Error ? e.message : 'کد نامعتبر است.');
                              } finally {
                                setBusy(false);
                              }
                            }}
                          >
                            تأیید شماره
                          </button>
                        )}
                        {regOtpSent && !regOtpVerified && (
                          <button
                            type="button"
                            className="authx-link"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await request('/auth/register/otp/request', {
                                  method: 'POST',
                                  body: { phone: regPhone },
                                  auth: false,
                                });
                              } catch (e) {
                                setError(e instanceof Error ? e.message : 'درخواست کد انجام نشد.');
                              } finally {
                                setBusy(false);
                              }
                            }}
                          >
                            ارسال دوباره
                          </button>
                        )}
                        {regOtpVerified && (
                          <span className="small" style={{ color: 'var(--ok, #16a34a)' }}>
                            شماره تأیید شد ✓
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}

              {isRegister && (
                <div>
                  <label className="authx-check">
                    <input
                      type="checkbox"
                      checked={terms}
                      onChange={(event) => {
                        setTerms(event.target.checked);
                        setFieldErrors((previous) => ({ ...previous, terms: '' }));
                      }}
                      aria-invalid={Boolean(fieldErrors.terms)}
                    />
                    <span>
                      <Link href="/terms" target="_blank" rel="noreferrer">
                        شرایط استفاده
                      </Link>{' '}
                      و{' '}
                      <Link href="/privacy" target="_blank" rel="noreferrer">
                        حریم خصوصی
                      </Link>{' '}
                      فروش‌یار را می‌پذیرم.
                    </span>
                  </label>
                  {fieldErrors.terms && (
                    <div className="authx-terms-error" role="alert">
                      {fieldErrors.terms}
                    </div>
                  )}
                </div>
              )}

              {loginMethod !== 'otp' || isRegister ? (
                <div className="authx-row">
                  <label className="authx-check">
                    <input
                      type="checkbox"
                      checked={remember}
                      onChange={(event) => setRemember(event.target.checked)}
                    />
                    ایمیل من را به خاطر بسپار
                  </label>
                </div>
              ) : null}

              {!isRegister && loginMethod === 'otp' && otpSent ? (
                <button
                  className="btn btn-primary btn-lg btn-block"
                  disabled={busy || otpCode.length !== 6}
                  type="submit"
                >
                  {busy ? <Spinner /> : 'ورود با کد'}
                </button>
              ) : (
                (isRegister || loginMethod === 'password') && (
                  <button
                    className="btn btn-primary btn-lg btn-block authx-submit"
                    disabled={busy}
                    type="submit"
                  >
                    {busy ? <Spinner /> : null}
                    {isRegister ? 'ساخت فروشگاه' : 'ورود به پنل'}
                  </button>
                )
              )}
            </form>

            {isRegister ? (
              <p className="authx-note">
                <IconShield size={13} style={{ verticalAlign: '-2px', marginInlineEnd: 4 }} />
                هر تغییری در موجودی و هر سفارش در دفتر گردش ثبت می‌شود.
              </p>
            ) : (
              <div className="authx-demo">
                <Link href="/#features">مشاهدهٔ نمونهٔ پاسخ‌های دستیار بدون ورود</Link>
              </div>
            )}

            {/* ورود مدیر سامانه عمداً از اینجا هم قابل دسترسی است: آدرس /admin
                را کسی حدس نمی‌زند و پشتیبانی هم باید راه ورود داشته باشد. */}
            <Link href="/admin/login" className="authx-back" style={{ color: 'var(--ink-3)', fontSize: 12 }}>
              <IconShield size={13} />
              ورود مدیر سامانه
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
