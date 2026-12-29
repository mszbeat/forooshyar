'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from '@/components/navigation-link';
import { connectedChannels } from '@/lib/connected-channels';
import { useAuth } from '@/lib/auth';
import { api, ApiError, request, type AttentionItem, type OrdersSummary, type Summary } from '@/lib/api';
import { faDate, faNum, relativeTime, toman, tomanShort, variantLabel } from '@/lib/format';
import { useRealtime } from '@/lib/realtime';
import { EmptyState, SkeletonBlock, SkeletonRows } from '@/components/ui';
import { SalesChart } from '@/components/sales-chart';
import { InventoryDonut } from '@/components/inventory-donut';
import {
  IconAlert,
  IconChat,
  IconChevronLeft,
  IconBolt,
  IconBox,
  IconCheckCircle,
  IconClock,
  IconMoney,
  IconPackage,
  IconPlus,
  IconSparkles,
  IconTrendUp,
  IconUpload,
  IconWallet,
} from '@/components/icons';

const REASONS: Record<string, string> = {
  sale: 'فروش',
  restock: 'شارژ موجودی',
  manual: 'اصلاح دستی',
  initial: 'موجودی اولیه',
};

export default function DashboardPage() {
  const { shop } = useAuth();
  const [payments, setPayments] = useState<boolean | null>(null);
  const [messages, setMessages] = useState<number | null>(null);
  const [orders, setOrders] = useState<OrdersSummary | null>(null);
  const version = useRef(0);
  const [planFailed, setPlanFailed] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [attention, setAttention] = useState<AttentionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attentionError, setAttentionError] = useState(false);
  const [tested, setTested] = useState(false);
  const [chartMetric, setChartMetric] = useState<'revenue' | 'units'>('revenue');
  const [planState, setPlanState] = useState<{
    mode: string;
    trialEndsAt: string | null;
    subscription: { planName: string; endsAt?: string; months?: number } | null;
    aiUsage?: { usedMonth: number; monthlyLimit: number; planName: string; exceeded: boolean } | null;
  } | null>(null);
  const [channelCount, setChannelCount] = useState<number | null>(null);

  const load = useCallback(async () => {
    const current = ++version.current;
    void api
      .ordersSummary()
      .then((data) => { if (version.current === current) setOrders(data); })
      .catch(() => { if (version.current === current) setOrders(null); });
    void api
      .conversations()
      .then((data) => { if (version.current === current) setMessages(data.counts.pending); })
      .catch(() => { if (version.current === current) setMessages(null); });
    try {
      const [summaryResult, attentionResult] = await Promise.allSettled([api.summary(), api.attention()]);
      if (version.current !== current) return;
      if (summaryResult.status === 'rejected') throw summaryResult.reason;
      setSummary(summaryResult.value);
      if (attentionResult.status === 'fulfilled') {
        setAttention(attentionResult.value);
        setAttentionError(false);
      } else {
        setAttention([]);
        setAttentionError(true);
      }
      setError('');
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : 'بارگذاری اطلاعات انجام نشد.');
    } finally {
      if (version.current === current) setLoading(false);
    }
  }, []);

  // رخداد زنده: هر تغییر سمت سرور (سفارش، پیام، موجودی، محصول) همین‌جا
  // بدون رفرش بازخوانی می‌شود. فعل و انفعال پنل با خودش هم بی‌ضرر است.
  useRealtime(['order', 'chat', 'stock', 'product'], () => {
    void load();
  });

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (shop) setTested(window.localStorage.getItem('forooshyar.botTested.' + shop.id) === '1');
  }, [shop]);
  useEffect(() => {
    request<{
      mode: string;
      trialEndsAt: string | null;
      subscription: { planName: string; endsAt?: string; months?: number } | null;
      aiUsage?: { usedMonth: number; monthlyLimit: number; planName: string; exceeded: boolean } | null;
    }>('/subscriptions/status')
      .then(setPlanState)
      .catch(() => setPlanFailed(true));
    api
      .paymentMethods()
      .then((rows) => setPayments(rows.some((row) => row.active)))
      .catch(() => setPayments(null));
    connectedChannels().then(({ active, complete }) => {
      setChannelCount(complete || active.length > 0 ? active.length : null);
    });
  }, []);

  if (loading) {
    return (
      <div className="stack">
        <div className="grid g-4">
          {[0, 1, 2, 3].map((index) => (
            <SkeletonBlock key={index} height={124} />
          ))}
        </div>
        <div className="split-even">
          <SkeletonBlock height={280} />
          <SkeletonBlock height={280} />
        </div>
        <div className="card">
          <SkeletonRows rows={4} />
        </div>
      </div>
    );
  }

  if (error && !summary) {
    return (
      <section
        className="card card-pad"
        role="alert"
        style={{ display: 'grid', gap: 14, justifyItems: 'start' }}
      >
        <div className="row" style={{ gap: 10, color: 'var(--danger)' }}>
          <IconAlert />
          <strong>بارگذاری اطلاعات داشبورد انجام نشد</strong>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          {error}
        </p>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setLoading(true);
              void load();
            }}
          >
            تلاش دوباره
          </button>
          <Link href="/app/products" className="btn btn-outline">
            رفتن به محصولات
          </Link>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          دادهٔ نمونه نمایش داده نمی‌شود؛ پس از وصل‌شدن سرور، خلاصهٔ واقعی فروشگاه بارگذاری خواهد شد.
        </p>
      </section>
    );
  }

  const sales = summary!.sales;
  const chartTotal = chartMetric === 'revenue' ? sales.week.revenue : sales.week.units;
  const previous = sales.previousWeek?.[chartMetric];
  const waiting = orders?.awaitingPayment;
  const tasks = [
    { status: 'NEEDS_REVIEW', count: orders?.counts?.NEEDS_REVIEW, label: 'رسید برای بررسی', Icon: IconWallet },
    { status: 'PAID', count: orders?.counts?.PAID, label: 'سفارش برای آماده‌سازی', Icon: IconBox },
    { status: 'PREPARING', count: orders?.counts?.PREPARING, label: 'سفارش در حال آماده‌سازی', Icon: IconPackage },
  ].filter(task => task.count);
  const empty = summary!.products.total === 0;

  const setup = [
    { label: 'افزودن محصول', done: !empty, href: '/app/products?new=1', icon: IconBox },
    { label: 'آزمایش پاسخ دستیار', done: tested, href: '/app/assistant', icon: IconChat },
    { label: 'ثبت کارت دریافت وجه', done: payments, href: '/app/settings#cards', icon: IconWallet },
    {
      label: 'اتصال کانال فروش',
      done: channelCount === null ? null : channelCount > 0,
      href: '/app/accounts',
      icon: IconBolt,
    },
  ];
  const pending = setup.filter((step) => !step.done);
  const setupCard = (
    <section className="card fy-setup">
      <div className="card-head">
        <b className="card-title">راه‌اندازی فروشگاه</b>
        <span className="badge b-brand">
          {faNum(setup.length - pending.length)} از {faNum(setup.length)}
        </span>
      </div>
      <div className="card-body">
        <div className="progress" role="progressbar" aria-label="پیشرفت فروشگاه" aria-valuenow={setup.length-pending.length} aria-valuemax={setup.length}>
          <span style={{ width: ((setup.length - pending.length) * 100) / setup.length + '%' }} />
        </div>
        {setup.map(({ label, href, icon: Icon, done }) => (
          <Link href={href} key={href} aria-current={pending[0]?.href===href?"step":undefined}>
            {done ? <IconCheckCircle size={20} style={{ color: 'var(--ok)' }} /> : <Icon size={20} />}
            <span>
              {label}
              {done === null ? ' (نامشخص)' : ''}
            </span>
            {done ? <small>انجام شد</small> : pending[0]?.href === href && done !== null ? <small>گام بعد</small> : <IconChevronLeft size={16} />}
          </Link>
        ))}
      </div>
    </section>
  );
  const subscription = planFailed ? (
    <div className="card card-pad" role="status">
      وضعیت اشتراک در دسترس نیست. <Link href="/#plans">مشاهدهٔ طرح‌ها</Link>
    </div>
  ) : (
    <SubscriptionCard planState={planState} channelCount={channelCount} />
  );
  const metrics = [
    {
      label: 'فروش امروز',
      icon: IconMoney,
      value: tomanShort(sales.today.revenue),
      unit: 'تومان',
      foot: faNum(sales.today.units) + ' قلم فروخته شده',
      href: '/app/orders',
    },
    {
      label: 'در انتظار پرداخت',
      icon: IconWallet,
      value: waiting == null ? '—' : faNum(waiting),
      unit: 'سفارش',
      foot: 'پیگیری سفارش‌ها',
      href: '/app/orders?status=AWAITING_PAYMENT',
    },
    {
      label: 'پیام‌های بی‌پاسخ',
      icon: IconChat,
      value: messages == null ? '—' : faNum(messages),
      unit: 'گفت‌وگو',
      foot: 'مشاهدهٔ پیام‌ها',
      href: '/app/conversations?filter=pending',
    },
    {
      label: 'کم‌موجود و ناموجود',
      icon: IconPackage,
      value: faNum(summary!.variants.outOfStock + summary!.variants.lowStock),
      unit: 'تنوع کالا',
      foot: faNum(summary!.variants.outOfStock) + ' ناموجود',
      href: '/app/products?filter=attention',
    },
  ];
  return (
    <div className="stack fy-dash">
      <div className="fy-title">
        <div>
          <h1>{empty ? 'راه‌اندازی فروشگاه' : 'نمای کلی فروشگاه'}</h1>
          <span>
            {new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'full' }).format(new Date())}
          </span>
        </div>
        {!empty && (
          <Link href="/app/products?new=1" className="btn btn-primary">
            <IconPlus size={19} />
            محصول جدید
          </Link>
        )}
      </div>
      {error && <div role="alert" className="card card-pad row-between">
        تازه‌سازی گزارش انجام نشد. آخرین اطلاعات دریافتی را می‌بینید.
        <button type="button" className="btn btn-outline btn-sm" onClick={() => void load()}>تلاش دوباره</button>
      </div>}
      {tasks.length > 0 && (
        <section className="sales-tasks" aria-label="پیگیری سفارش‌ها">
          <strong><IconBolt size={19} /> پیگیری سفارش‌ها</strong>
          {tasks.map(({ status, count, label, Icon }) => (
            <Link key={status} href={'/app/orders?status=' + status}>
              <Icon size={17} /> {faNum(count!)} {label} <IconChevronLeft size={15} />
            </Link>
          ))}
        </section>
      )}
      {empty ? (
        <>
          <div className="split">
            <section className="fy-welcome">
              <img src="/brand/yar.webp" alt="" width={210} height={210} />
              <div>
                <h2>با اولین محصول شروع کنید</h2>
                <p>نام، قیمت و موجودی را ثبت کنید تا دستیار بتواند به مشتری پاسخ بدهد.</p>
                <div className="fy-buttons">
                  <Link href="/app/products?new=1" className="btn btn-primary">
                    <IconPlus size={19} />
                    افزودن محصول
                  </Link>
                  <Link href="/app/import" className="btn btn-outline">
                    <IconUpload size={19} />
                    ورود از فایل
                  </Link>
                </div>
              </div>
            </section>
            {setupCard}
          </div>
          {subscription}
        </>
      ) : (
        <>
          <div className="fy-metrics">
            {metrics.map(({ label, icon: Icon, value, unit, foot, href }) => (
              <Link className="card" href={href} key={label}>
                <div>
                  <i>
                    <Icon size={21} />
                  </i>
                  {label}
                </div>
                <b>{value}</b> {unit}
                <small>
                  {foot}
                  <IconChevronLeft size={15} />
                </small>
              </Link>
            ))}
          </div>
          <div className="split">
            <section className="card">
              <div className="card-head">
                <div>
                  <div className="card-title">روند فروش هفتگی</div>
                  <div className="card-desc">{faNum(sales.week.units)} قلم در ۷ روز گذشته</div>
                </div>
                <div className="chart-switch" role="group" aria-label="نوع نمودار">
                  <button
                    type="button"
                    aria-pressed={chartMetric === 'revenue'}
                    className={chartMetric === 'revenue' ? 'on' : ''}
                    onClick={() => setChartMetric('revenue')}
                  >
                    درآمد
                  </button>
                  <button
                    type="button"
                    aria-pressed={chartMetric === 'units'}
                    className={chartMetric === 'units' ? 'on' : ''}
                    onClick={() => setChartMetric('units')}
                  >
                    تعداد
                  </button>
                </div>
              </div>
              <div className="card-body">
                {chartTotal === 0 ? (
                  <EmptyState
                    icon={<IconTrendUp />}
                    title="در این هفته فروشی ثبت نشده"
                    description="با ثبت اولین فروش، نمودار درآمد و تعداد اقلام اینجا به‌روز می‌شود."
                    action={
                      <Link href="/app/products" className="btn btn-soft">
                        رفتن به محصولات
                      </Link>
                    }
                  />
                ) : (
                  <SalesChart series={sales.series} metric={chartMetric} />
                )}
              </div>
              <div className="card-foot row-between sales-comparison" aria-live="polite">
                <span>۷ روز اخیر <strong>{chartMetric === 'revenue' ? toman(chartTotal) : faNum(chartTotal) + ' قلم'}</strong></span>
                {previous !== undefined && (
                  <span>۷ روز قبل <strong>{chartMetric === 'revenue' ? toman(previous) : faNum(previous) + ' قلم'}</strong></span>
                )}
              </div>
            </section>

            <section className="card fy-stock">
              <div className="card-head">
                <div className="card-title">وضعیت انبار</div>
                <span className="small muted">{faNum(summary!.products.active)} محصول فعال</span>
              </div>
              <div className="card-body">
                <InventoryDonut
                  total={summary!.variants.total}
                  low={summary!.variants.lowStock}
                  out={summary!.variants.outOfStock}
                />
                <div className="row-between small">
                  موجودی کل <b>{faNum(summary!.inventory.totalStock)} عدد</b>
                </div>
                <div className="row-between small">
                  ارزش انبار <b>{toman(summary!.inventory.value)}</b>
                </div>
              </div>
            </section>
          </div>

          <div className="split-even">
            <section className="card">
              <div className="card-head">
                <div>
                  <div className="card-title">نیازمند رسیدگی</div>
                  <div className="card-desc">ناموجود، کم‌موجود یا موجودی قدیمی</div>
                </div>
                <Link href="/app/products?filter=attention" className="btn btn-ghost btn-sm">
                  همه
                </Link>
              </div>
              {attentionError ? (
                <div className="card-body small muted" role="status">
                  فهرست نیازمند رسیدگی از سرور دریافت نشد؛ آمار دیگر داشبورد بر اساس دادهٔ واقعی نمایش داده
                  می‌شود.
                </div>
              ) : attention.length === 0 ? (
                <EmptyState
                  icon={<IconCheckCircle />}
                  title="همه‌چیز مرتب است"
                  description="واریانتی با موجودی کم یا ناموجود پیدا نشد."
                />
              ) : (
                <div className="list">
                  {attention.slice(0, 6).map((item) => (
                    <Link className="list-row stock-link" key={item.id} href={'/app/products?product=' + item.product.id}>
                      <span
                        className="avatar"
                        style={{
                          background: item.severity === 'out' ? 'var(--danger-soft)' : 'var(--amber-soft)',
                          color: item.severity === 'out' ? 'var(--danger)' : 'var(--amber)',
                          borderColor: item.severity === 'out' ? 'var(--danger-line)' : 'var(--amber-line)',
                        }}
                      >
                        <IconPackage size={16} />
                      </span>
                      <div className="list-main">
                        <div className="list-title">{item.product.title}</div>
                        <div className="list-sub">
                          {variantLabel(item)} · {toman(item.price)}
                        </div>
                      </div>
                      <span
                        className={`badge ${item.severity === 'out' ? 'b-red' : item.severity === 'low' ? 'b-amber' : 'b-gray'}`}
                      >
                        {item.severity === 'out'
                          ? 'ناموجود'
                          : item.severity === 'low'
                            ? `موجودی ${faNum(item.stock)}`
                            : `به‌روزرسانی ${relativeTime(item.stockUpdatedAt)}`}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section className="card">
              <div className="card-head">
                <div>
                  <div className="card-title">آخرین تغییرات موجودی</div>
                  <div className="card-desc">دفتر گردش، جدیدترین تراکنش‌ها</div>
                </div>
              </div>
              {summary!.recent.length === 0 ? (
                <EmptyState
                  icon={<IconClock />}
                  title="هنوز تراکنشی ثبت نشده"
                  description="فروش یا شارژ موجودی انجام دهید تا اینجا نمایش داده شود."
                />
              ) : (
                <div className="list">
                  {summary!.recent.slice(0, 6).map((movement) => (
                    <div className="list-row" key={movement.id}>
                      <span
                        className="avatar"
                        style={{
                          background: movement.delta < 0 ? 'var(--danger-soft)' : 'var(--ok-soft)',
                          color: movement.delta < 0 ? 'var(--danger)' : 'var(--ok)',
                          borderColor: movement.delta < 0 ? 'var(--danger-line)' : '#cbe9db',
                        }}
                      >
                        {movement.delta < 0 ? '−' : '+'}
                      </span>
                      <div className="list-main">
                        <div className="list-title">{movement.variant.product.title}</div>
                        <div className="list-sub">
                          {variantLabel(movement.variant)} · {REASONS[movement.reason] ?? movement.reason}
                        </div>
                      </div>
                      <div style={{ textAlign: 'left' }}>
                        <div
                          className="num strong"
                          style={{ color: movement.delta < 0 ? 'var(--danger)' : 'var(--ok)' }}
                        >
                          {movement.delta < 0 ? '−' : '+'}
                          {faNum(Math.abs(movement.delta))}
                        </div>
                        <div className="small muted">{relativeTime(movement.createdAt)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <div className={pending.length ? 'split-even' : 'stack'}>
            {subscription}
            {pending.length ? setupCard : <div className="ux-complete" role="status"><IconCheckCircle size={21}/>هر چهار مرحلهٔ راه‌اندازی فروشگاه کامل شد.<Link href="/app/conversations">مشاهدهٔ گفتگوها</Link></div>}
          </div>
        </>
      )}
      <Link href="/app/assistant/wizard" className="fy-guide">
        <IconSparkles size={22} /> تنظیم لحن و پاسخ‌های دستیار <IconChevronLeft size={18} />
      </Link>
    </div>
  );
}

/* ------------------------------------------------------------ subscription card */

/**
 * وضعیت اشتراک: نام پلن، روزهای باقی‌مانده، تاریخ انقضا (شمسی)، مصرف
 * اکانت‌های متصل و دکمه‌ی تمدید/ارتقا. اگر اشتراک منقضی شده باشد، توضیح
 * می‌دهد که بات قفل است ولی داده‌ها حذف نشده‌اند.
 */
function SubscriptionCard({
  planState,
  channelCount,
}: {
  planState: {
    mode: string;
    trialEndsAt: string | null;
    subscription: { planName: string; endsAt?: string; months?: number } | null;
    aiUsage?: { usedMonth: number; monthlyLimit: number; planName: string; exceeded: boolean } | null;
  } | null;
  channelCount: number | null;
}) {
  if (!planState) return <SkeletonBlock height={110} />;

  const endsAt = planState.subscription?.endsAt ?? planState.trialEndsAt;
  const daysLeft = endsAt ? Math.max(0, Math.ceil((new Date(endsAt).getTime() - Date.now()) / 86400000)) : 0;
  const expired = planState.mode === 'expired';
  const trial = planState.mode === 'trial';

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <div className="card-title">اشتراک فروشگاه</div>
          <div className="card-desc">
            {expired
              ? 'اشتراک فعال ندارید؛ بات قفل است ولی اطلاعات و سفارش‌های شما محفوظ است.'
              : trial
                ? `دوره‌ی آزمایشی — ${faNum(daysLeft)} روز باقی‌مانده`
                : `پلن ${planState.subscription?.planName ?? ''} — ${faNum(daysLeft)} روز باقی‌مانده`}
          </div>
        </div>
        <span className={`badge ${expired ? 'b-red' : daysLeft <= 7 ? 'b-amber' : 'b-green'}`}>
          <span className="dot" />
          {expired ? 'منقضی' : trial ? 'آزمایشی' : 'فعال'}
        </span>
      </div>
      <div className="card-body" style={{ display: 'grid', gap: 12 }}>
        <div className="row-between" style={{ alignItems: 'center' }}>
          <div className="row" style={{ gap: 18, flexWrap: 'wrap' }}>
            {endsAt && (
              <span className="small muted">
                انقضا: <strong style={{ color: 'var(--ink)' }}>{faDate(endsAt)}</strong>
              </span>
            )}
            <span className="small muted">
              کانال‌های متصل:{' '}
              <strong style={{ color: 'var(--ink)' }}>
                {channelCount === null ? '—' : faNum(channelCount)}
              </strong>
            </span>
          </div>
          <Link href="/#plans" className="btn btn-outline btn-sm">
            {expired ? 'فعال‌سازی اشتراک' : 'تمدید / ارتقا'}
          </Link>
        </div>
        {planState.aiUsage && planState.aiUsage.monthlyLimit > 0 && (
          <div>
            <div className="row-between">
              <span className="small muted">پاسخ هوش مصنوعی این ماه ({planState.aiUsage.planName})</span>
              <span className="small">
                {faNum(planState.aiUsage.usedMonth)} از {faNum(planState.aiUsage.monthlyLimit)}
              </span>
            </div>
            <div
              className="progress"
              role="progressbar"
              aria-valuenow={planState.aiUsage.usedMonth}
              aria-valuemax={planState.aiUsage.monthlyLimit}
              aria-label="مصرف پاسخ هوش مصنوعی"
            >
              <span
                style={{
                  width: `${Math.min(100, (planState.aiUsage.usedMonth / planState.aiUsage.monthlyLimit) * 100)}%`,
                  background: planState.aiUsage.exceeded ? 'var(--danger)' : 'var(--brand)',
                }}
              />
            </div>
            {planState.aiUsage.exceeded && (
              <p className="small" style={{ color: 'var(--danger)', margin: '6px 0 0' }}>
                سقف پر شد؛ پاسخ‌های قالبی ارسال می‌شود. برای افزایش سقف، پلن را ارتقا دهید.
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
