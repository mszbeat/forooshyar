'use client';

import { useEffect, useState, useRef } from 'react';
import Link from '@/components/navigation-link';
import { connectedChannels } from '@/lib/connected-channels';
import { api, ApiError } from '@/lib/api';
import { readDraft, saveDraft } from '@/lib/drafts';
import { Field, PageHeader, SkeletonBlock, Spinner, useToast } from '@/components/ui';
import { IconAlertCircle, IconCheckCircle } from '@/components/icons';

type Step = 1 | 2 | 3;

const STEPS = [
  { n: 1 as Step, title: 'اطلاعات کسب‌وکار و لحن' },
  { n: 2 as Step, title: 'منابع دانش' },
  { n: 3 as Step, title: 'رفتار و اتصال' },
];

/**
 * ویزارد راه‌اندازی دستیار (۳ مرحله).
 * مرحله ۱: اطلاعات کسب‌وکار + لحن با جمله‌ی نمونه.
 * مرحله ۲: منابع دانش (Q&A) — لینک به زبانه‌ی دانش صفحه‌ی دستیار.
 * مرحله ۳: رفتار (ارجاع، ساعت کاری) + وضعیت اتصال کانال‌ها.
 */
export default function WizardPage() {
  const toast = useToast();
  const [shopId, setShopId] = useState('');
  const [step, setStep] = useState<Step>(1);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    name: '',
    tone: '',
    shipping: '',
    payment: '',
    workingHours: '',
    returns: '',
    handoffMessage: '',
  });
  const [complete, setComplete] = useState(false);
  const [testing, setTesting] = useState(false);
  const [restored, setRestored] = useState(false);
  const initial = useRef(form);
  const key = 'seller.' + shopId + '.wizard';
  const [sample, setSample] = useState('');
  const [knowledgeCount, setKnowledgeCount] = useState(0);
  const [channels, setChannels] = useState<Awaited<ReturnType<typeof connectedChannels>> | null>(null);

  useEffect(() => {
    api
      .shop()
      .then((data) => {
        setShopId(data.id);
        const original = {
          name: data.name,
          tone: data.tone,
          shipping: data.shipping,
          payment: data.payment,
          workingHours: data.workingHours,
          returns: data.returns ?? '',
          handoffMessage: data.handoffMessage,
        };
        initial.current = original;
        const restoredForm = {...original};
        try {
          const saved = JSON.parse(readDraft('seller.' + data.id + '.wizard') || '{}');
          if ([1,2,3].includes(saved.step)) setStep(saved.step);
          for (const k of Object.keys(original) as (keyof typeof original)[]) {
            if (k !== 'payment' && typeof saved.changes?.[k] === 'string') {
              restoredForm[k] = saved.changes[k];
              setRestored(true);
            }
          }
        } catch { /* Invalid drafts should not prevent editing. */ }
        setForm(restoredForm);
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
    api
      .knowledge()
      .then((list) => setKnowledgeCount(list.filter((item) => item.active).length))
      .catch(() => undefined);
    connectedChannels().then(setChannels);
  }, []);

  useEffect(() => {
    if (!shopId || complete || loading) return;
    const changes = Object.fromEntries(Object.entries(form).filter(([field, value]) =>
      field !== 'payment' && initial.current[field as keyof typeof form] !== value));
    saveDraft(key, JSON.stringify({step, changes}));
  }, [shopId, key, step, form, complete, loading]);

  const set = (key: keyof typeof form) => (event: { target: { value: string } }) =>
    setForm((previous) => ({ ...previous, [key]: event.target.value }));

  async function saveStep() {
    if (busy) return;
    if (!form.name.trim()) { setStep(1); toast.error('نام فروشگاه را وارد کنید'); return; }
    setBusy(true);
    try {
      const changes = Object.fromEntries(Object.entries(form).filter(([field,value]) =>
        initial.current[field as keyof typeof form] !== value));
      if (Object.keys(changes).length) await api.updateShop(changes);
      initial.current = form;
      setRestored(false);
      if (step < 3) {
        setStep((step + 1) as Step);
        toast.success('اطلاعات فروشگاه ذخیره شد');
      } else {
        saveDraft(key, '');
        setComplete(true);
      }
    } catch (problem) {
      toast.error('ذخیره انجام نشد', problem instanceof ApiError ? problem.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function testSample() {
    if (!sample.trim() || testing) return;
    setTesting(true);
    try {
      const reply = await api.botPreview(sample.trim());
      toast.success('پاسخ آزمایشی آماده است', reply.text.slice(0, 120));
      if (reply.text && shopId) {
        try {
          localStorage.setItem('forooshyar.botTested.' + shopId, '1');
        } catch {}
      }
    } catch (problem) {
      toast.error('دریافت پاسخ انجام نشد', problem instanceof ApiError ? problem.message : undefined);
    } finally { setTesting(false); }
  }

  if (loading) {
    return (
      <div className="stack">
        <SkeletonBlock height={64} />
        <SkeletonBlock height={320} />
      </div>
    );
  }

  if (!shopId) return <div role="alert" className="card card-pad">دریافت اطلاعات فروشگاه انجام نشد. <button className="btn btn-outline" onClick={()=>location.reload()}>تلاش مجدد</button></div>;
  if (complete) return <section className="card ux-finish">
    <IconCheckCircle size={36}/>
    <h1 role="status">تنظیمات دستیار آماده است</h1>
    <p>{channels?.active.length ? 'یک سؤال واقعی را در بخش آزمایش دستیار امتحان کنید.' : 'برای دریافت پیام مشتریان، وضعیت اتصال کانال‌های فروش را بررسی کنید.'}</p>
    <div className="row"><Link className="btn btn-primary" href={channels?.active.length?'/app/assistant':'/app/accounts'}>{channels?.active.length?'آزمایش دستیار':'کانال‌های فروش'}</Link>
    <Link className="btn btn-outline" href="/app">داشبورد</Link></div>
  </section>;
  return (
    <div className="stack">
      <PageHeader
        eyebrow="راه‌اندازی"
        title="راه‌اندازی دستیار فروش"
        description="در سه قدم، دستیار را برای فروشگاه‌تان آماده کنید."
      />

      <progress className="ux-progress" aria-label="پیشرفت راه‌اندازی دستیار" max={3} value={step}/>
      {restored && <div className="row-between" role="status">پیش‌نویس این فروشگاه بازیابی شد.
        <button className="btn btn-ghost" onClick={()=>{setForm(initial.current);setRestored(false);setStep(1)}}>بازگشت به مقادیر ذخیره‌شده</button></div>}
      <div className="chip-tabs" role="group" aria-label="مراحل راه‌اندازی" style={{ marginBottom: 4 }}>
        {STEPS.map((item) => (
          <button
            key={item.n} disabled={busy} aria-current={step === item.n ? "step" : undefined}
            type="button"
            className={`chip-btn ${step === item.n ? 'on' : ''}`}
            onClick={() => setStep(item.n)}
          >
            {item.n.toLocaleString('fa-IR')} · {item.title}
          </button>
        ))}
      </div>

      {step === 1 && (
        <section className="card" inert={busy} aria-busy={busy}>
          <div className="card-head">
            <div className="card-title">مرحله‌ی ۱ — اطلاعات کسب‌وکار و لحن</div>
          </div>
          <div className="card-body" style={{ display: 'grid', gap: 14 }}>
            <Field label="نام فروشگاه" required htmlFor="wz-name">
              <input
                id="wz-name"
                className="input"
                required
                maxLength={200}
                value={form.name}
                onChange={set('name')}
              />
            </Field>
            <Field
              label="لحن پاسخ"
              htmlFor="wz-tone"
              hint="لحن فقط نحوه‌ی گفتن را عوض می‌کند؛ قیمت و موجودی همیشه از کاتالوگ می‌آید."
            >
              <input
                id="wz-tone"
                className="input"
                maxLength={2000}
                value={form.tone}
                onChange={set('tone')}
                placeholder="صمیمی و مؤدبانه، بدون اغراق"
              />
            </Field>
            <Field
              label="جمله‌ی نمونه برای آزمایش لحن"
              htmlFor="wz-sample"
              hint="یک سؤال نمونه بنویسید و پاسخ آزمایشی را ببینید."
            >
              <div className="row" style={{ gap: 8 }}>
                <input
                  id="wz-sample"
                  className="input"
                  value={sample}
                  onChange={(event) => setSample(event.target.value)}
                  placeholder="قیمت مانتو کتان چنده؟"
                />
                <button type="button" className="btn btn-outline" disabled={!sample.trim() || testing} aria-busy={testing} onClick={() => void testSample()}>
                  {testing ? <Spinner/> : null} آزمایش
                </button>
              </div>
            </Field>
            <Field label="شرایط ارسال" htmlFor="wz-shipping">
              <textarea
                id="wz-shipping"
                className="textarea"
                maxLength={2000}
                value={form.shipping}
                onChange={set('shipping')}
                placeholder="ارسال با پست پیشتاز…"
              />
            </Field>
            <Field
              label="روش پرداخت"
              htmlFor="wz-payment"
              hint="پرداخت مشتری همیشه کارت‌به‌کارت است؛ شماره کارت‌ها را در تنظیمات ثبت کنید."
            >
              <textarea
                id="wz-payment"
                className="textarea"
                maxLength={2000}
                value={form.payment}
                onChange={set('payment')}
                placeholder="پرداخت کارت‌به‌کارت…"
              />
            </Field>
          </div>
          <div className="card-foot row-between">
            <span className="small muted">مرحله‌ی ۱ از ۳</span>
            <button className="btn btn-primary" disabled={busy} onClick={() => void saveStep()}>
              {busy && <Spinner size={14} />}ذخیره و ادامه
            </button>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="card" inert={busy} aria-busy={busy}>
          <div className="card-head">
            <div className="card-title">مرحله‌ی ۲ — منابع دانش</div>
          </div>
          <div className="card-body" style={{ display: 'grid', gap: 14 }}>
            <div className="alert alert-info">
              <IconCheckCircle />
              <span>
                الان {knowledgeCount.toLocaleString('fa-IR')} پرسش‌وپاسخ فعال دارید. هرچه بیشتر، دستیار کمتر
                به شما ارجاع می‌دهد.
              </span>
            </div>
            <p className="small muted" style={{ lineHeight: 1.95 }}>
              محصولات و خدمات از کاتالوگ می‌آیند. این‌جا سؤال‌های پرتکرار را بنویسید: مرجوعی، کد تخفیف، ضمانت،
              زمان تحویل و…
            </p>
            <div className="row">
              <Link href="/app/assistant?tab=knowledge" className="btn btn-outline">
                افزودن پرسش‌وپاسخ
              </Link>
              <Link href="/app/products" className="btn btn-outline">
                مشاهده کاتالوگ
              </Link>
            </div>
          </div>
          <div className="card-foot row-between">
            <button className="btn btn-ghost" onClick={() => setStep(1)}>
              مرحله‌ی قبل
            </button>
            <button className="btn btn-primary" onClick={() => setStep(3)}>
              ادامه
            </button>
          </div>
        </section>
      )}

      {step === 3 && (
        <section className="card" inert={busy} aria-busy={busy}>
          <div className="card-head">
            <div className="card-title">مرحله‌ی ۳ — رفتار و اتصال</div>
          </div>
          <div className="card-body" style={{ display: 'grid', gap: 14 }}>
            <Field label="ساعت کاری" htmlFor="wz-hours">
              <input
                id="wz-hours"
                className="input"
                maxLength={2000}
                value={form.workingHours}
                onChange={set('workingHours')}
                placeholder="شنبه تا پنجشنبه، ۱۰ صبح تا ۸ شب"
              />
            </Field>
            <Field label="سیاست مرجوعی و تعویض" htmlFor="wz-returns">
              <textarea
                id="wz-returns"
                className="textarea"
                maxLength={2000}
                value={form.returns}
                onChange={set('returns')}
                placeholder="تا ۷ روز پس از دریافت…"
              />
            </Field>
            <Field
              label="پیام ارجاع به فروشنده"
              htmlFor="wz-handoff"
              hint="وقتی بات بعد از چند سؤال هم منظور مشتری را نفهمید."
            >
              <textarea
                id="wz-handoff"
                className="textarea"
                maxLength={2000}
                value={form.handoffMessage}
                onChange={set('handoffMessage')}
              />
            </Field>

            <div style={{ borderTop: '1px solid var(--line)', paddingTop: 14, display: 'grid', gap: 8 }}>
              <div className="card-title">حساب‌های متصل</div>
              {!channels && <SkeletonBlock height={52} />}
              {channels && !channels.complete && <p role="status">وضعیت بعضی کانال‌ها در دسترس نیست.</p>}
              {channels?.complete && channels.active.length === 0 && (
                <div className="alert alert-warn">
                  <IconAlertCircle />
                  <span>
                    هنوز هیچ کانالی وصل نیست. برای اینکه دستیار به مشتری جواب بدهد، یک کانال فروش وصل کنید.
                  </span>
                </div>
              )}
              {channels?.active.map((platform, index) => (
                <div
                  key={index}
                  className="row-between"
                  style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '10px 12px' }}
                >
                  <span className="strong" style={{ fontSize: 'var(--fs-sm)' }}>
                    {platform === 'INSTAGRAM'
                      ? 'اینستاگرام'
                      : platform === 'TELEGRAM'
                        ? 'تلگرام'
                        : platform === 'BALE'
                          ? 'بله'
                          : 'روبیکا'}
                  </span>
                  <span className="badge b-green">وصل است</span>
                </div>
              ))}
              <div className="row">
                <Link href="/app/accounts" className="btn btn-outline btn-sm">
                  اتصال کانال‌ها
                </Link>
              </div>
            </div>
          </div>
          <div className="card-foot row-between">
            <button className="btn btn-ghost" onClick={() => setStep(2)}>
              مرحله‌ی قبل
            </button>
            <div className="row" style={{ gap: 8 }}>
              <Link href="/app/assistant" className="btn btn-outline">
                آزمایش دستیار
              </Link>
              <button className="btn btn-primary" disabled={busy} onClick={() => void saveStep()}>
                {busy && <Spinner size={14} />}ذخیره نهایی
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
