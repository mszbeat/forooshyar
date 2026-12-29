'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import Link from '@/components/navigation-link';
import { useRouter } from 'next/navigation';
import { readDraft, saveDraft } from '@/lib/drafts';
import { asciiDigits, mobile, otpDigits } from '@/lib/input';

import { useAuth } from '@/lib/auth';
import { ApiError } from '@/lib/api';
import { request } from '@/lib/api';
import { Field, Spinner, useToast } from '@/components/ui';
import {
  IconAlertCircle,
  IconCheckCircle,
  IconEye,
  IconShield,
} from '@/components/icons';

const credentials = () => import('@/lib/credentials');
/** مقصد بعد از ورود؛ فقط مسیرهای داخلی مجاز است (جلوگیری از open-redirect). */
function safeNext(): string {
  if (typeof window === 'undefined') return '/app';
  const next = new URLSearchParams(window.location.search).get('next');
  return next && next.startsWith('/') && !next.startsWith('//') && !next.includes('\\') ? next : '/app';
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
  const fieldsRef = useRef<HTMLDivElement>(null);

  // Keep server feedback and the first invalid field visible inside the form.
  useEffect(() => {
    if (error || notice) fieldsRef.current?.scrollTo({ top: 0 });
  }, [error, notice]);

  function showFieldErrors(errors: Record<string, string>) {
    setFieldErrors(errors);
    const first = Object.keys(errors)[0];
    if (first) document.getElementById(first)?.focus();
  }

  // لینک‌های بیرونی (?mode=register) و ایمیل به‌خاطر‌سپرده‌شده.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('mode') === 'register') setMode('register');
    const draftName = readDraft('signup.name');
    if (draftName) setValues(v => ({...v, shopName: draftName.slice(0,200)}));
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
    if (key === 'shopName') saveDraft('signup.name', event.target.value);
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
    setValues((previous) => ({ ...previous, password: '' }));
    // حالت در URL هم ثبت می‌شود تا رفرش/اشتراک‌گذاری همان حالت را بدهد.
    const params = new URLSearchParams(window.location.search);
    if (next === 'register') params.set('mode', 'register');
    else params.delete('mode');
    const query = params.toString();
    router.replace(query ? `/login?${query}` : '/login', { scroll: false });
  }

  async function sendLoginCode() {
    if (!mobile(otpPhone)) {
      setError('شماره موبایل معتبر وارد کنید.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request('/auth/otp/request', {
        method: 'POST',
        body: { phone: mobile(otpPhone) },
        auth: false,
      });
      setOtpSent(true);
      const message = otpSent ? 'کد جدید ارسال شد.' : 'اگر شماره در حساب شما تأیید شده باشد، کد ارسال شد.';
      setNotice(message);
      toast.info('درخواست کد ثبت شد', message);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'درخواست کد انجام نشد.');
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    // اعتبارسنجی قبل از ارسال؛ خطاها زیر هر فیلد نمایش داده می‌شوند.
    if (mode === 'login' && loginMethod === 'otp') {
      if (!otpSent) return sendLoginCode();
      if (!mobile(otpPhone)) {
        setError('شماره موبایل معتبر وارد کنید.');
        return;
      }
      if (otpCode.trim().length !== 6) {
        setError('کد ۶ رقمی را کامل وارد کنید.');
        return;
      }
    }
    setBusy(true);
    try {
      if (mode === 'login' && loginMethod === 'otp') {
        await loginOtp(mobile(otpPhone), otpCode);
        router.replace(safeNext());
        return;
      }
      const { loginSchema, registerSchema } = await credentials();
      const parsed = mode === 'register' ? registerSchema.safeParse({ ...values, terms }) : loginSchema.safeParse(values);
      if (!parsed.success) {
        const errors: Record<string, string> = {};
        for (const issue of parsed.error.issues) {
          const key = String(issue.path[0] ?? 'form');
          if (!errors[key]) errors[key] = issue.message;
        }
        showFieldErrors(errors);
        return;
      }
      if (mode === 'register') {
        if (regPhone.trim() && !regOtpVerified) {
          setError('شماره موبایل را با کد یک‌بارمصرف تأیید کنید یا شماره را خالی بگذارید.');
          return;
        }
        await register(
          values.email.trim(),
          values.password,
          values.shopName.trim(),
          regPhone.trim() || undefined,
          regPhone.trim() ? regCode.trim() : undefined,
        );
        saveDraft('signup.name', '');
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
      toast.error('ورود یا ثبت‌نام ناموفق بود', message);
    } finally {
      setBusy(false);
    }
  }

  const isRegister = mode === 'register';
  const isOtp = !isRegister && loginMethod === 'otp';
  const completed = [values.shopName.trim().length >= 2, /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.email.trim()), values.password.length >= 10, terms, ...(regPhone.trim() ? [regOtpVerified] : [])];
  const submitLabel = isRegister ? 'ساخت فروشگاه' : isOtp ? (otpSent ? 'ورود با کد' : 'ارسال کد') : 'ورود به پنل';

  return (
    <main className={`authx ${isRegister ? 'register' : 'login'}`}>
      <aside className="authx-visual">
        <img alt="" src="/brand/yar.webp" width="420" height="420" />
        <h2>{isRegister ? 'دستیار فروشگاهتان را بسازید' : 'به سلورا خوش آمدید'}</h2>
        <p>گفت‌وگو، سفارش و موجودی فروشگاه را یک‌جا مدیریت کنید.</p>
      </aside>

      <div className="authx-form-side">
        <div className="authx-form-card">
          <div className="authx-tabs" role="tablist" aria-label="ورود یا ثبت‌نام" onKeyDown={event=>{
            if (['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) {
              event.preventDefault();
              const index=event.key==='Home'?0:event.key==='End'?1:isRegister?0:1;
              const target = event.currentTarget.querySelectorAll('button')[index];
              target.focus();target.click();
            }
          }}>
            <button type="button" role="tab" tabIndex={isRegister?-1:0} disabled={busy} aria-selected={!isRegister} onClick={() => switchMode('login')}>
              ورود
            </button>
            <button
              type="button"
              role="tab" tabIndex={isRegister?0:-1} disabled={busy}
              aria-selected={isRegister}
              onClick={() => switchMode('register')}
            >
              ثبت‌نام
            </button>
          </div>

          <div className="authx-pane" key={mode}>
            <div className="authx-head">
              <h1>{isRegister ? 'ساخت حساب فروشنده' : 'ورود به پنل فروشنده'}</h1>
              {isRegister && <progress className="ux-progress" value={completed.filter(Boolean).length} max={completed.length} aria-label="تکمیل اطلاعات ثبت‌نام"/>}
              {!isRegister && <p>به سفارش‌ها، موجودی و پیام‌های فروشگاه دسترسی داشته باشید.</p>}
            </div>

            <form className="authx-form" onSubmit={submit} onFocus={() => { if (!isOtp) void credentials().catch(() => undefined); }}>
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
              <div
                className="authx-fields"
                key={isRegister ? 'register' : loginMethod}
                ref={fieldsRef}
                role="group"
                tabIndex={isRegister ? 0 : undefined}
                aria-label={isRegister ? 'اطلاعات ثبت‌نام' : 'اطلاعات ورود'}
              >
                {error && (
                  <div className="alert alert-error" role="alert">
                    <IconAlertCircle />
                    <span>{error}</span>
                  </div>
                )}

                {notice && !error && (
                  <div className="alert alert-info" role="status">
                    <IconCheckCircle />
                    <span>{notice}</span>
                  </div>
                )}
                {isRegister && (
                  <Field
                    label="نام فروشگاه"
                    required
                    htmlFor="shopName"
                    hint="مشتری‌ها این نام را در پاسخ‌های خودکار می‌بینند."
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

                {isOtp ? (
                  <>
                    <Field
                      label="شماره موبایل تأییدشده"
                      required
                      htmlFor="otpPhone"
                      hint="کد فقط به شمارهٔ تأییدشدهٔ حساب ارسال می‌شود."
                    >
                      <input
                        id="otpPhone"
                        autoComplete="tel"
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
                          autoComplete="one-time-code"
                          className="input input-ltr"
                          dir="ltr"
                          inputMode="numeric"
                          maxLength={24}
                          value={otpCode}
                          onChange={(e) => setOtpCode(otpDigits(e.target.value))}
                        />
                      </Field>
                    )}
                    {otpSent && (
                      <button type="button" className="authx-link" disabled={busy} onClick={sendLoginCode}>
                        ارسال دوبارهٔ کد
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <Field label="ایمیل" required htmlFor="email" error={fieldErrors.email}>
                      <input
                        id="email"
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
                          aria-invalid={Boolean(fieldErrors.password)}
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
                      hint="برای دریافت پیامک سفارش، شماره‌تان را با کد تأیید کنید."
                    >
                      <input
                        id="regPhone" autoComplete="tel"
                        className="input input-ltr"
                        dir="ltr"
                        inputMode="tel"
                        placeholder="09123456789"
                        value={regPhone}
                        onChange={(e) => {
                          setRegPhone(asciiDigits(e.target.value));
                          setRegCode('');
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
                              id="regCode" autoComplete="one-time-code"
                              className="input input-ltr"
                              dir="ltr"
                              inputMode="numeric"
                              maxLength={24}
                              value={regCode}
                              onChange={(e) => {
                                setRegCode(otpDigits(e.target.value));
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
              </div>
              <div className="authx-actions">
                {isRegister && (
                  <div>
                    <label className="authx-check">
                      <input
                        type="checkbox"
                        id="terms"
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
                        سلورا را می‌پذیرم.
                      </span>
                    </label>
                    {fieldErrors.terms && (
                      <div className="authx-terms-error" role="alert">
                        {fieldErrors.terms}
                      </div>
                    )}
                  </div>
                )}

                {!isOtp ? (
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
                <button
                  className="btn btn-primary btn-lg btn-block authx-submit" aria-busy={busy}
                  disabled={busy || (isOtp && (otpSent ? otpCode.length !== 6 : !otpPhone))}
                  type="submit"
                >
                  {busy && <Spinner />}
                  {submitLabel}
                </button>
              </div>
            </form>
          </div>

          <div className="authx-links">
            <Link href="/#features">مشاهدهٔ دمو</Link>
            <Link href="/admin/login">
              <IconShield size={15} />
              ورود مدیر سامانه
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
