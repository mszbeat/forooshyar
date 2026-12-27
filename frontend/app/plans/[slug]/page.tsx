'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import Link from '@/components/navigation-link';
import { useParams, useRouter } from 'next/navigation';
import { checkoutDestination, MONTH_CHIPS, durationDiscountPercent, plansApi, type Plan, type Quote } from '@/lib/plans';
import { toman } from '@/lib/format';
import { readDraft, saveDraft } from '@/lib/drafts';
import { useAuth } from '@/lib/auth';
import {
  IconArrowLeft,
  IconCheckCircle,
  IconInstagram,
  IconLock,
  IconStore,
  IconTelegram,
} from '@/components/icons';

const fa = (n: number) => n.toLocaleString('fa-IR');

function discountPercent(plan: Plan): number {
  if (!plan.listMonthlyPrice || plan.listMonthlyPrice <= plan.monthlyPrice) return 0;
  return Math.round(((plan.listMonthlyPrice - plan.monthlyPrice) / plan.listMonthlyPrice) * 100);
}

export default function PlanDetailPage() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const { token, ready } = useAuth();

  const draftKey = 'seller.plan.' + params.slug;
  const [restored, setRestored] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [months, setMonths] = useState(1);
  const [extraInstagram, setExtraInstagram] = useState(0);
  const [orderSms, setOrderSms] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [opening, navigate] = useTransition();
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    setNotFound(false);
    setPlan(null);
    plansApi
      .bySlug(params.slug)
      .then((row) => {
        if (!mounted) return;
        const fromUrl = new URLSearchParams(location.search);
        const saved = fromUrl.has('duration') ? '' : readDraft(draftKey);
        const selection = saved ? new URLSearchParams(saved) : fromUrl;
        setRestored(Boolean(saved));
        const n = Number(selection.get('duration'));
        const pages = Number(selection.get('pages'));
        const limit = row.instagramLimit === 0 ? 50 : Math.min(50, row.instagramLimit - 1);
        setMonths(Number.isInteger(n) && n >= 1 && n <= 18 ? n : 1);
        setExtraInstagram(Number.isInteger(pages) && pages > 0 && pages <= limit ? pages : 0);
        setOrderSms(!row.orderSmsIncluded && !!row.orderSmsMonthlyPrice && selection.get('sms') === '1');
        setPlan(row);
      })
      .catch(() => {
        if (mounted) setNotFound(true);
      });
    return () => {
      mounted = false;
    };
  }, [params.slug, draftKey]);

  const sliding = useRef(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!plan || plan.monthlyPrice === 0 || plan.slug === 'custom') return;
    if (plan.slug !== params.slug) return;
    const choices = new URLSearchParams({ duration:String(months), pages:String(extraInstagram), sms:orderSms?'1':'0' });
    saveDraft(draftKey, months===1 && !extraInstagram && !orderSms ? '' : choices.toString());
    const url = new URL(location.href);
    if (url.searchParams.has('duration')) {
      choices.forEach((value, key) => url.searchParams.set(key, value));
      if (url.href !== location.href) history.replaceState(history.state, '', url.href);
    }
    let active = true;
    const controller = new AbortController();
    const delay = sliding.current ? 85 : 0;
    sliding.current = false;
    setQuote(null);
    setError('');
    setQuoteLoading(true);
    const timer = setTimeout(() => {
      plansApi
        .quote({ planId: plan.id, months, extraInstagram, orderSms }, controller.signal)
        .then((result) => {
          if (active) setQuote(result);
        })
        .catch(() => {
          if (active) setError('دریافت مبلغ نهایی ممکن نشد. دوباره تلاش کنید.');
        })
        .finally(() => {
          if (active) setQuoteLoading(false);
        });
    }, delay);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [plan, months, extraInstagram, orderSms, attempt, draftKey, params.slug]);

  const clientDiscount = useMemo(() => durationDiscountPercent(months), [months]);
  const maxExtra =
    plan?.instagramLimit === 0 ? 50 : Math.max(0, Math.min(50, (plan?.instagramLimit ?? 1) - 1));
  const expiry = useMemo(() => {
    if (!quote?.endsAt) return null;
    try {
      return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'long' }).format(new Date(quote.endsAt));
    } catch {
      return null;
    }
  }, [quote]);

  const isCustom = plan?.slug === 'custom';
  const isFree = plan?.monthlyPrice === 0 && !isCustom;

  async function checkout() {
    if (!plan) return;
    if (isCustom) {
      navigate(() => router.push('/support'));
      return;
    }
    if (isFree) {
      navigate(() => router.push(token ? '/app' : '/login?mode=register'));
      return;
    }
    setError('');
    if (!token) {
      const selection = new URLSearchParams({
        duration: String(months),
        pages: String(extraInstagram),
        sms: orderSms ? '1' : '0',
      });
      navigate(() => router.push(
        '/login?mode=register&next=' +
          encodeURIComponent('/plans/' + encodeURIComponent(plan.slug) + '?' + selection),
      ));
      return;
    }
    setPaying(true);
    try {
      const { url } = await plansApi.checkout({ planId: plan.id, months, extraInstagram, orderSms });
      const destination = checkoutDestination(url);
      saveDraft(draftKey, '');
      window.location.href = destination;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'خطا در پرداخت');
      setPaying(false);
    }
  }

  if (notFound) {
    return (
      <div className="land">
        <div className="land-wrap plan-detail">
          <p className="plan-detail-missing">این پلن پیدا نشد یا غیرفعال است.</p>
          <Link className="btn btn-outline" href="/#plans">
            بازگشت به پلن‌ها
          </Link>
        </div>
      </div>
    );
  }

  if (!plan) {
    return (
      <div className="land">
        <div className="land-wrap plan-detail">
          <div className="plan-detail-skeleton" aria-label="در حال بارگذاری" />
        </div>
      </div>
    );
  }

  if (isCustom || isFree)
    return (
      <div className="land">
        <article className="fy-direct">
          <Link href="/#plans" className="plan-detail-back">
            همهٔ طرح‌ها
          </Link>
          <h1>{plan.name}</h1>
          <p>{plan.description}</p>
          <ul>
            {plan.features.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
          <button type="button" className="btn btn-primary" disabled={opening || !ready} aria-busy={opening} onClick={checkout}>
            {opening ? "در حال انتقال…" : isCustom ? 'درخواست مشاوره' : token ? 'رفتن به فروشگاه' : 'ساخت فروشگاه رایگان'}
          </button>
        </article>
      </div>
    );
  const discount = discountPercent(plan);

  return (
    <div className="land">
      <div className="land-wrap plan-detail">
        <Link className="plan-detail-back" href="/#plans">
          همه پلن‌ها
        </Link>

        <ol className="ux-steps" aria-label="مراحل خرید اشتراک">
          <li data-done="true"><IconCheckCircle size={17}/> انتخاب طرح</li>
          <li aria-current={paying?undefined:'step'} data-done={paying}>۲ · تنظیم اشتراک</li>
          <li aria-current={paying?'step':undefined}>۳ · پرداخت</li>
        </ol>
        {restored && <div className="row-between plan-restored" role="status">انتخاب قبلی شما بازیابی شد.
          <button type="button" className="btn btn-ghost" onClick={()=>{setRestored(false);setMonths(1);setExtraInstagram(0);setOrderSms(false)}}>انتخاب از ابتدا</button>
        </div>}
        <div className="plan-detail-grid">
          <div className="plan-detail-main">
            <div className="plan-detail-head">
              <span className="plan-card-ico">
                <IconStore size={20} />
              </span>
              <div>
                <h1 className="plan-detail-name">{plan.name}</h1>
                {plan.tagline && <p className="plan-detail-tagline">{plan.tagline}</p>}
              </div>
              {plan.isPopular && (
                <span className="plan-popular-badge" style={{ position: 'static' }}>
                  محبوب‌ترین
                </span>
              )}
            </div>

            {plan.description && <p className="plan-detail-desc">{plan.description}</p>}

            <div className="plan-detail-limits">
              <span className="plan-limit-chip">
                <IconInstagram size={15} />{' '}
                {plan.instagramLimit ? fa(plan.instagramLimit) + ' اتصال اینستاگرام' : 'اینستاگرام نامحدود'}
              </span>
              <span className="plan-limit-chip">
                <IconTelegram size={15} />{' '}
                {plan.telegramLimit ? fa(plan.telegramLimit) + ' اتصال تلگرام' : 'تلگرام نامحدود'}
              </span>
              <span className="plan-limit-chip">
                {plan.monthlyMessageLimit > 0
                  ? `${fa(plan.monthlyMessageLimit)} پیام در ماه`
                  : 'پیام نامحدود'}
              </span>
              <span className="plan-limit-chip">
                {plan.productLimit > 0 ? `${fa(plan.productLimit)} محصول` : 'محصول نامحدود'}
              </span>
            </div>

            <ul className="plan-detail-feats">
              {(plan.features ?? []).map((feature) => (
                <li key={feature}>
                  <IconCheckCircle size={16} className="plan-feat-ico" />
                  {feature}
                </li>
              ))}
            </ul>

            <div className="plan-detail-options">
              <div className="plan-opt">
                <div className="plan-opt-head">
                  <span>مدت اشتراک</span>
                  {clientDiscount > 0 && (
                    <span className="plan-card-discount">{fa(clientDiscount)}٪ تخفیف مدت</span>
                  )}
                </div>
                <div className="plan-months" role="group" aria-label="مدت اشتراک">
                  {MONTH_CHIPS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`plan-month ${months === m ? 'active' : ''}`}
                      aria-pressed={months === m}
                      onClick={() => setMonths(m)}
                    >
                      {fa(m)} ماه
                    </button>
                  ))}
                </div>
                <label
                  className="small muted"
                  htmlFor="months-range"
                  style={{ display: 'block', marginTop: 8 }}
                >
                  یا مدت دلخواه: {fa(months)} ماه (۱ تا ۱۸)
                </label>
                <input
                  id="months-range"
                  type="range"
                  min={1}
                  max={18}
                  step={1}
                  value={months}
                  onChange={(e) => { sliding.current = true; setMonths(Number(e.target.value)); }}
                  className="plan-month-range"
                  aria-label="مدت اشتراک به ماه"
                />
              </div>

              <div className="plan-opt">
                <div className="plan-opt-head">
                  <span>پیج اینستاگرام اضافه</span>
                  <span className="small muted">{toman(plan.extraInstagramPrice)} برای هر پیج</span>
                </div>
                <div className="plan-extra">
                  <button
                    type="button"
                    className="plan-stepper"
                    aria-label="کاهش پیج اضافه"
                    disabled={extraInstagram <= 0}
                    onClick={() => setExtraInstagram((n) => Math.max(0, n - 1))}
                  >
                    −
                  </button>
                  <span className="plan-extra-count">{fa(extraInstagram)} پیج</span>
                  <button
                    type="button"
                    className="plan-stepper"
                    aria-label="افزایش پیج اضافه"
                    disabled={extraInstagram >= maxExtra}
                    onClick={() => setExtraInstagram((n) => Math.min(maxExtra, n + 1))}
                  >
                    +
                  </button>
                </div>
                <p className="small muted">درگاه پرداخت اینستاگرام برای هر پیج جداگانه فعال می‌شود.</p>
              </div>

              <div className="plan-opt">
                <div className="plan-opt-head">
                  <span>پیامک سفارش</span>
                  {plan.orderSmsIncluded ? (
                    <span className="plan-card-discount">در این پلن گنجانده شده</span>
                  ) : (plan.orderSmsMonthlyPrice ?? 0) > 0 ? (
                    <span className="small muted">{toman(plan.orderSmsMonthlyPrice ?? 0)} در ماه</span>
                  ) : null}
                </div>
                {plan.orderSmsIncluded ? (
                  <p className="small muted">
                    پس از هر سفارش، پیامک تأیید برای مشتری و اطلاع به شما ارسال می‌شود.
                  </p>
                ) : (plan.orderSmsMonthlyPrice ?? 0) > 0 ? (
                  <>
                    <label className="row" style={{ gap: 8 }}>
                      <input
                        type="checkbox"
                        checked={orderSms}
                        onChange={(event) => setOrderSms(event.target.checked)}
                      />
                      فعال‌کردن پیامک سفارش با هزینه‌ی اضافه
                    </label>
                    <p className="small muted">
                      پس از هر سفارش پرداخت‌شده، پیامک تأیید برای مشتری و اطلاع به شما ارسال می‌شود. اگر الان
                      فعال نکنید، بعداً از پنل هم می‌توانید بخرید و فعال کنید.
                    </p>
                  </>
                ) : (
                  <p className="small muted">پیامک سفارش در این پلن در دسترس نیست.</p>
                )}
              </div>
            </div>
            <a className="jump-to-summary" href="#plan-summary">
              <strong>{quoteLoading ? 'در حال محاسبه…' : quote ? toman(quote.total) : 'بررسی مبلغ'}</strong>
              <span>خلاصه خرید <IconArrowLeft size={16}/></span>
            </a>
          </div>

          <aside className="plan-detail-side">
            <div className="plan-summary" id="plan-summary" tabIndex={-1}>
              <div className="plan-summary-head">خلاصه خرید</div>
              <dl className="plan-summary-rows">
                <div>
                  <dt>قیمت ماهانه</dt>
                  <dd>{toman(plan.monthlyPrice)}</dd>
                </div>
                <div>
                  <dt>مدت</dt>
                  <dd>{fa(months)} ماه</dd>
                </div>
                {quote && quote.durationDiscountPercent > 0 && (
                  <div>
                    <dt>تخفیف مدت</dt>
                    <dd className="plan-summary-save">{fa(quote.durationDiscountPercent)}٪</dd>
                  </div>
                )}
                {quote && quote.extraInstagram > 0 && (
                  <div>
                    <dt>پیج اضافه ({fa(quote.extraInstagram)})</dt>
                    <dd>{toman(quote.addonMonthly * quote.months)}</dd>
                  </div>
                )}
                {quote && quote.orderSmsMonthly > 0 && (
                  <div>
                    <dt>پیامک سفارش</dt>
                    <dd>{toman(quote.orderSmsMonthly * quote.months)}</dd>
                  </div>
                )}
                {quote && quote.codeDiscountAmount > 0 && (
                  <div>
                    <dt>تخفیف</dt>
                    <dd className="plan-summary-save">−{toman(quote.codeDiscountAmount)}</dd>
                  </div>
                )}
                <div className="plan-summary-total" aria-live="polite" aria-busy={quoteLoading}>
                  <dt>مبلغ قابل پرداخت</dt>
                  <dd aria-live="polite">
                    {quoteLoading ? 'در حال محاسبه' : quote ? toman(quote.total) : '—'}
                  </dd>
                </div>
              </dl>
              {expiry && <p className="plan-summary-expiry">اعتبار اشتراک تا {expiry}</p>}
              {error && (
                <p className="plan-summary-error" role="alert">
                  {error}
                </p>
              )}
              {!quote && error && (
                <button
                  type="button"
                  className="btn btn-outline btn-block"
                  onClick={() => retry((i) => i + 1)}
                >
                  تلاش دوباره
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary btn-block"
                aria-busy={paying || opening}
                disabled={!ready || opening || paying || quoteLoading || !quote}
                onClick={checkout}
              >
                {opening ? 'در حال انتقال به ثبت‌نام…' : paying ? 'در حال انتقال به درگاه…' : token ? 'پرداخت و فعال‌سازی' : 'ثبت‌نام و پرداخت'}
              </button>
              <p className="plan-summary-note">
                <IconLock size={13} /> پرداخت امن با درگاه بانکی؛ پس از پرداخت، اشتراک بلافاصله فعال می‌شود.
              </p>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
