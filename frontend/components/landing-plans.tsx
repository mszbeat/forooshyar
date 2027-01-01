'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  Sprout,
  ShoppingBag,
  Layers,
  Crown,
  Building2,
  Check,
  ChevronDown,
  Table2,
} from '@/components/glyphs';
import { Foil } from './landing-effects';
import { observeScrollActivity } from '@/lib/scroll-activity';
import Link from '@/components/navigation-link';
import { plansApi, type Plan } from '@/lib/plans';
import { faNum, toman } from '@/lib/format';

const limits = [
  ['productLimit', 'تعداد محصول'],
  ['monthlyMessageLimit', 'پاسخ ماهانه'],
  ['dailyMessageLimit', 'پاسخ روزانه'],
  ['instagramLimit', 'صفحهٔ اینستاگرام'],
  ['telegramLimit', 'ربات تلگرام'],
  ['automationLimit', 'اتوماسیون'],
  ['smsLimit', 'پیامک ماهانه'],
] as const;
type Limit = (typeof limits)[number][0];
function capacity(plan: Plan, key: Limit) {
  if (plan.slug === 'custom') return 'توافقی';
  const n = plan[key] ?? 0;
  if (key === 'smsLimit') return faNum(n);
  return n ? faNum(n) : 'نامحدود';
}
function price(plan: Plan) {
  if (plan.slug === 'free') return '۶ روز رایگان';
  if (plan.slug === 'custom') return 'درخواست مشاوره';
  return plan.monthlyPrice ? toman(plan.monthlyPrice) : 'رایگان';
}
const name = (plan: Plan) => (plan.slug === 'free' ? 'آزمایشی' : plan.name);
function PlanCard({ plan, index, live }: { plan: Plan; index: number; live: boolean }) {
  const { slug, isPopular, monthlyPrice, listMonthlyPrice } = plan;
  const trial = slug === 'free',
    custom = slug === 'custom';
  const Icon = trial
    ? Sprout
    : custom
      ? Building2
      : slug === 'max'
        ? Crown
        : slug === 'ultra'
          ? Layers
          : ShoppingBag;
  const href = trial
    ? '/login?mode=register'
    : custom
      ? '/support?contact=1'
      : '/plans/' + encodeURIComponent(slug);
  const action = trial ? 'شروع رایگان' : custom ? 'درخواست مشاوره' : 'جزئیات طرح';
  const benefits = custom
    ? plan.features.slice(0, 3)
    : [
        capacity(plan, 'productLimit') + ' محصول',
        capacity(plan, 'monthlyMessageLimit') + ' پاسخ در ماه',
        !plan.instagramLimit && !plan.telegramLimit
          ? 'اتصال نامحدود'
          : capacity(plan, 'instagramLimit') + ' پیج و ' + capacity(plan, 'telegramLimit') + ' ربات',
      ];
  return (
    <Link href={href} className={'tier' + (trial ? ' trial' : '') + (isPopular ? ' pick' : '')}
      style={{ '--hue': (index * 67) % 360 } as CSSProperties}>
      {!trial && <Foil live={live} />}
      <span className="tier-top">
        <span className="tile">
          <Icon />
        </span>
        <b>{name(plan)}</b>
        {isPopular && <span className="popular">محبوب</span>}
      </span>
      <span className="tier-price">
        {!trial && !custom && listMonthlyPrice > monthlyPrice && <del>{toman(listMonthlyPrice)}</del>}
        {trial ? (
          <>
            <strong>رایگان</strong> برای ۶ روز
          </>
        ) : custom ? (
          <strong>توافقی</strong>
        ) : monthlyPrice ? (
          <>
            <strong>{faNum(monthlyPrice)}</strong> تومان
          </>
        ) : (
          <strong>رایگان</strong>
        )}
      </span>
      {(plan.tagline || plan.description) && <span className="tier-summary">{plan.tagline || plan.description}</span>}
      <span className="benefits">
        {benefits.map((b, i) => (
          <span key={i}>
            <Check />
            {b}
          </span>
        ))}
      </span>
      <span className="learn">{action}</span>
    </Link>
  );
}
function Compare({ plans }: { plans: Plan[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="compare"
        aria-expanded={open}
        aria-controls="comparison"
        onClick={() => setOpen(!open)}
      >
        <Table2 />
        مقایسهٔ پلن‌ها
        <ChevronDown />
      </button>
      <div id="comparison" inert={!open}>
        <div>
          <div className="home-table" tabIndex={0} role="region" aria-label="جدول مقایسهٔ پلن‌ها">
            <table>
              <thead>
                <tr>
                  <th scope="col">امکانات</th>
                  {plans.map((p) => (
                    <th key={p.id} scope="col">
                      {name(p)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {limits.map(([key, title]) => (
                  <tr key={key}>
                    <th scope="row">{title}</th>
                    {plans.map((p) => (
                      <td key={p.id}>{capacity(p, key)}</td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <th scope="row">هزینه</th>
                  {plans.map((p) => (
                    <td key={p.id}>{price(p)}</td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">ویژگی‌ها</th>
                  {plans.map((p) => (
                    <td key={p.id} className="feature-list">
                      {p.features.join('، ') || p.tagline || '—'}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
export function LandingPlans() {
  const [rows, setRows] = useState<Plan[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    plansApi
      .list()
      .then((plans) => {
        if (active) setRows(plans);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  // One observer for all CSS foils, regardless of how many plans the API returns.
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const shelf = grid.current;
    if (!shelf) return;
    const foils = shelf.querySelectorAll('span.foil');
    if (!foils.length) return;
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        (entry.target as HTMLElement).dataset.visible = String(entry.isIntersecting);
      });
    });
    foils.forEach(foil => observer.observe(foil));
    let scrolling = false;
    const sync = () => shelf.toggleAttribute('data-paused', scrolling || document.hidden);
    const unsubscribe = observeScrollActivity(active => {
      scrolling = active;
      sync();
    });
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      observer.disconnect();
      unsubscribe();
      document.removeEventListener('visibilitychange', sync);
    };
  }, [rows]);
  const featured = rows?.findIndex(plan => plan.isPopular && plan.slug !== 'free');
  return (
    <section className="tariffs" id="plans">
      <div className="pricehead">
        <h2>تعرفه‌ها</h2>
        <p className="units">قیمت‌ها برای یک ماه است.</p>
      </div>
      {rows?.length ? (
        <>
          <div className="tiers" ref={grid}>
            {rows.map((plan, index) => (
              <PlanCard key={plan.id} plan={plan} index={index} live={index === featured} />
            ))}
          </div>
          <Compare plans={rows} />
        </>
      ) : !failed && !rows ? (
        <div className="tiers" aria-busy="true" role="status" aria-label="در حال دریافت تعرفه‌ها">
          {[0, 1, 2, 3].map(key => (
            <span className="tier tier-skeleton" aria-hidden="true" key={key}>
              <i /><i /><i /><i /><i />
            </span>
          ))}
        </div>
      ) : (
        <div className="tiers-placeholder" role="status">
          {failed ? 'دریافت تعرفه‌ها انجام نشد.' : 'فعلاً طرحی برای نمایش وجود ندارد.'}
          <button
            onClick={() => {
              setFailed(false);
              setRows(null);
              setAttempt(attempt + 1);
            }}
          >
            تلاش مجدد
          </button>
        </div>
      )}
    </section>
  );
}
