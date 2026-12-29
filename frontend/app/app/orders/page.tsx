'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from '@/components/navigation-link';
import {
  api,
  ApiError,
  type Order,
  type OrderStatus,
  type OrdersSummary,
  type PaymentReceipt,
} from '@/lib/api';
import { faDateTime, faNum, relativeTime, toman } from '@/lib/format';
import { useRealtime } from '@/lib/realtime';
import {
  EmptyState,
  Modal,
  PageHeader,
  Segmented,
  SkeletonBlock,
  Spinner,
  StatCard,
  useToast,
} from '@/components/ui';
import {
  IconAlertCircle,
  IconChevronDown,
  IconArrowLeft,
  IconBox,
  IconCheckCircle,
  IconClock,
  IconDownload,
  IconMoney,
  IconPackage,
  IconRefresh,
  IconSend,
  IconSearch,
  IconWallet,
  IconX,
} from '@/components/icons';

type Filter = 'all' | OrderStatus;
const PAGE_SIZE = 30;


const STATUS: Record<OrderStatus, { label: string; tone: string }> = {
  AWAITING_PAYMENT: { label: 'در انتظار پرداخت', tone: 'b-amber' },
  RECEIPT_RECEIVED: { label: 'رسید دریافت شد', tone: 'b-blue' },
  NEEDS_REVIEW: { label: 'نیاز به بررسی رسید', tone: 'b-amber' },
  PAID: { label: 'پرداخت‌شده', tone: 'b-brand' },
  PREPARING: { label: 'در حال آماده‌سازی', tone: 'b-blue' },
  SHIPPED: { label: 'ارسال‌شده', tone: 'b-blue' },
  COMPLETED: { label: 'تحویل‌شده', tone: 'b-green' },
  CANCELLED: { label: 'لغوشده', tone: 'b-red' },
  EXPIRED: { label: 'منقضی‌شده', tone: 'b-gray' },
};

const NEXT: Partial<Record<OrderStatus, { to: OrderStatus; label: string; icon: 'send' | 'check' }[]>> = {
  NEEDS_REVIEW: [
    { to: 'PAID', label: 'تأیید رسید و پرداخت‌شده', icon: 'check' },
    { to: 'AWAITING_PAYMENT', label: 'رد رسید (بازگشت به انتظار)', icon: 'check' },
  ],
  PAID: [
    { to: 'PREPARING', label: 'شروع آماده‌سازی', icon: 'send' },
    { to: 'CANCELLED', label: 'لغو سفارش', icon: 'check' },
  ],
  PREPARING: [
    { to: 'SHIPPED', label: 'ارسال شد', icon: 'send' },
    { to: 'CANCELLED', label: 'لغو سفارش', icon: 'check' },
  ],
  SHIPPED: [{ to: 'COMPLETED', label: 'تحویل شد', icon: 'check' }],
};

/** «کوچه بهار» را «کوچه کوچه بهار» نمی‌کنیم. */
function stripPrefix(value: string, words: string[]): string {
  const text = value.trim();
  for (const word of words) {
    if (text.startsWith(`${word} `)) return text.slice(word.length + 1).trim();
  }
  return text;
}

export default function OrdersPage() {
  const toast = useToast();
  const [orders, setOrders] = useState<Order[]>([]);
  const [summary, setSummary] = useState<OrdersSummary | null>(null);
  const [search, setSearch] = useState('');
  const [statsOpen, setStatsOpen] = useState(false);
  const params = useSearchParams();
  const requestedOrder = params.get('order');
  const status = params.get('status');
  const filter: Filter = status && Object.hasOwn(STATUS, status) ? status as OrderStatus : 'all';
  const [summaryFailed, setSummaryFailed] = useState(false);
  const [term, setTerm] = useState('');
  const [pages, setPages] = useState<string[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [listError, setListError] = useState('');
  const [revision, setRevision] = useState(0);
  const after = pages.at(-1);
  const listAnchor = useRef<HTMLDivElement>(null);
  const returnToList = useRef(false);

  function selectFilter(value: Filter) {
    setPages([]);
    const url = new URL(location.href);
    if (value === 'all') url.searchParams.delete('status');
    else url.searchParams.set('status', value);
    history.replaceState(null, '', url);
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      if (search.trim() !== term) {
        setPages([]);
        setTerm(search.trim());
      }
    }, 280);
    return () => clearTimeout(timer);
  }, [search, term]);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [open, setOpen] = useState<Order | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [receipts, setReceipts] = useState<PaymentReceipt[]>([]);
  const [rowFlash, setRowFlash] = useState<string | null>(null);
  const [changedId, setChangedId] = useState<string | null>(null);
  useEffect(() => setLoading(true), [filter, term, after]);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  useRealtime(['order', 'stock'], refresh);

  useEffect(() => {
    let active = true;
    api.orders({ q: term, status: filter === 'all' ? undefined : filter, after, limit: PAGE_SIZE + 1 })
      .then((list) => {
        if (!active) return;
        setListError('');
        setHasMore(list.length > PAGE_SIZE);
        setOrders(list.slice(0, PAGE_SIZE));
      })
      .catch((problem) => {
        if (active) setListError(problem instanceof ApiError ? problem.message : 'دریافت سفارش‌ها انجام نشد.');
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
        setRefreshing(false);
        if (returnToList.current) {
          listAnchor.current?.focus({ preventScroll: true });
          listAnchor.current?.scrollIntoView({ block: 'start' });
          returnToList.current = false;
        }
      });
    return () => { active = false; };
  }, [filter, term, after, revision]);

  useEffect(() => {
    let active = true;
    api.ordersSummary().then(data => {
      if (!active) return;
      setSummary(data);
      setSummaryFailed(false);
    }).catch(() => { if (active) setSummaryFailed(true); });
    api.receiptQueue().then(data => { if (active) setReceipts(data); })
      .catch(() => { if (active) toast.error('صف بررسی رسیدها در دسترس نیست'); });
    return () => { active = false; };
  }, [revision, toast]);

  useEffect(() => {
    setOpen(current => current ? orders.find(item => item.id === current.id) ?? current : null);
  }, [orders]);

  // پیوند عمیق از اعلان: `?order=<id>` همان سفارش را باز می‌کند.
  useEffect(() => {
    setRowFlash(requestedOrder);
    setOpenId(requestedOrder);
  }, [requestedOrder]);

  useEffect(() => {
    if (!rowFlash) return;
    const timer = window.setTimeout(() => setRowFlash(null), 2600);
    return () => window.clearTimeout(timer);
  }, [rowFlash]);

  // A notification can point to an older order or one outside the current filter.
  useEffect(() => {
    if (!openId || loading) return;
    let active = true;
    const match = orders.find(item => item.id === openId);
    if (match) {
      setOpen(match);
      setOpenId(null);
    } else {
      api.order(openId).then(order => {
        if (active) setOpen(order);
      }).catch(() => {
        if (active) toast.error('این سفارش در دسترس نیست.');
      }).finally(() => {
        if (active) setOpenId(null);
      });
    }
    return () => { active = false; };
  }, [openId, loading, orders, toast]);

  const counts = useMemo(() => {
    const base: Record<Filter, number> = {
      all: orders.length,
      AWAITING_PAYMENT: 0,
      RECEIPT_RECEIVED: 0,
      NEEDS_REVIEW: 0,
      PAID: 0,
      PREPARING: 0,
      SHIPPED: 0,
      COMPLETED: 0,
      CANCELLED: 0,
      EXPIRED: 0,
    };
    if (summary?.counts) {
      Object.assign(base, summary.counts);
      base.all = Object.values(summary.counts).reduce((sum, n) => sum + n, 0);
    } else {
      for (const order of orders) base[order.status] += 1;
    }
    return base;
  }, [orders, summary]);

  async function reviewReceipt(receipt: PaymentReceipt, decision: 'CONFIRMED' | 'REJECTED') {
    setBusyId(receipt.id);
    try {
      await api.reviewReceipt(receipt.id, decision);
      toast.success(
        decision === 'CONFIRMED'
          ? 'رسید تأیید شد و سفارش پرداخت‌شده شد.'
          : 'رسید رد شد؛ سفارش به انتظار پرداخت برگشت.',
      );
      refresh();
    } catch (problem) {
      toast.error('بررسی رسید انجام نشد', problem instanceof ApiError ? problem.message : undefined);
    } finally {
      setBusyId(null);
    }
  }

  async function changeStatus(order: Order, status: OrderStatus) {
    setBusyId(order.id);
    try {
      const updated = await api.setOrderStatus(order.id, status);
      setChangedId(updated.id);
      setOrders((current) =>
        current.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)),
      );
      setOpen((current) => (current && current.id === updated.id ? { ...current, ...updated } : current));
      toast.success('وضعیت سفارش به‌روز شد', `${updated.code} → ${STATUS[updated.status].label}`);
      refresh();
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 409) refresh();
      toast.error('تغییر وضعیت انجام نشد', problem instanceof ApiError ? problem.message : undefined);
    } finally {
      setBusyId(null);
    }
  }

  const unfiltered = !after && !term && filter === 'all';
  return (
    <>
      <PageHeader
        eyebrow="فروش"
        title="سفارش‌ها"
        description="پرداخت، آماده‌سازی و تحویل هر سفارش را پیگیری کنید."
        actions={
          <button className="btn btn-ghost btn-sm" onClick={() => {
            setRefreshing(true);
            refresh();
          }} disabled={loading || refreshing} aria-busy={refreshing}>
            {refreshing ? <Spinner size={14} /> : <IconRefresh size={14} />}
            به‌روزرسانی
          </button>
        }
      />

      {summaryFailed && <div role="status" className="card card-pad mt-4 row-between">
        {summary ? 'آمار سفارش‌ها به‌روز نشد.' : 'آمار کل در دسترس نیست. شمارنده‌ها فقط این صفحه را نشان می‌دهند.'}
        <button className="btn btn-outline btn-sm" onClick={refresh}>تازه‌سازی آمار</button>
      </div>}
      {summary && <div className="card mt-4 order-summary">
        <button
          type="button"
          className="summary-toggle"
          onClick={() => setStatsOpen(!statsOpen)}
          aria-expanded={statsOpen}
        >
          <span>{statsOpen ? 'بستن خلاصه' : 'خلاصه سفارش‌ها'}</span>
          <b>{faNum(counts.PAID + counts.PREPARING)} در انتظار ارسال</b>
          <IconChevronDown size={18} />
        </button>
        <div className="grid g-5 kpi-orders orders-kpi-grid">
          <StatCard
            icon={<IconClock size={15} />}
            label="در انتظار پرداخت"
            value={faNum(summary?.awaitingPayment ?? 0)}
            unit="سفارش"
            tone={(summary?.awaitingPayment ?? 0) > 0 ? 'amber' : undefined}
            foot={<span className="small muted">منتظر پرداخت مشتری</span>}
          />
          <StatCard
            icon={<IconWallet size={15} />}
            label="فروش ۲۴ ساعت"
            value={toman(summary?.revenueLast24h ?? 0)}
            foot={<span className="small muted">{faNum(summary?.paidLast24h ?? 0)} سفارش پرداخت‌شده</span>}
          />
          <StatCard
            icon={<IconPackage size={15} />}
            label="در انتظار ارسال"
            value={faNum(counts.PAID + counts.PREPARING)}
            unit="سفارش"
            foot={<span className="small muted">{faNum(counts.PREPARING)} در حال آماده‌سازی</span>}
          />
          <StatCard
            icon={<IconCheckCircle size={15} />}
            label="تحویل‌شده"
            value={faNum(counts.COMPLETED)}
            unit="سفارش"
            foot={<span className="small muted">از ابتدا تا امروز</span>}
          />
          {/*
            لغوشده‌ها: قبلاً هیچ‌جا شمرده نمی‌شدند؛ فروشنده فقط با فیلتر کردن
            می‌فهمید چند سفارش لغو شده. حالا هم مجموع و هم ۲۴ ساعت گذشته این‌جاست.
          */}
          <StatCard
            icon={<IconX size={15} />}
            label="لغوشده"
            value={faNum(summary?.cancelled ?? counts.CANCELLED)}
            unit="سفارش"
            tone={(summary?.cancelledLast24h ?? 0) > 0 ? 'amber' : undefined}
            foot={
              <span className="small muted">
                {(summary?.cancelledLast24h ?? 0) > 0
                  ? `${faNum(summary?.cancelledLast24h ?? 0)} مورد در ۲۴ ساعت گذشته`
                  : 'بدون لغو در ۲۴ ساعت'}
              </span>
            }
          />
        </div>
      </div>}

      {receipts.length > 0 && (
        <div className="card card-pad stack mt-4" style={{ borderColor: 'var(--amber, #f59e0b)' }}>
          <div className="row-between">
            <div className="card-title">🧾 رسیدهای نیاز به بررسی ({faNum(receipts.length)})</div>
            <span className="small muted">رسیدهایی که خودکار تأیید نشدند؛ یک کلیک تأیید/رد کنید.</span>
          </div>
          {receipts.map((receipt) => (
            <div
              key={receipt.id}
              className="row-between"
              style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '10px 12px' }}
            >
              <div>
                <div className="strong" style={{ fontSize: 'var(--fs-sm)' }}>
                  سفارش {receipt.order?.code ?? receipt.orderId} ·{' '}
                  {receipt.order ? toman(receipt.order.total) : ''}
                </div>
                <div className="small muted">{receipt.verdictReason}</div>
                {receipt.checksJson?.length > 0 && (
                  <div className="small muted" style={{ marginTop: 4 }}>
                    {receipt.checksJson.map((check) => (
                      <span
                        key={check.check}
                        style={{
                          marginInlineEnd: 8,
                          color: check.ok ? 'var(--ok, #0f7b4f)' : 'var(--danger, #b42318)',
                        }}
                      >
                        {check.ok ? '✓' : '✗'} {check.detail}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button
                  className="btn btn-primary btn-sm"
                  disabled={busyId === receipt.id}
                  onClick={() => void reviewReceipt(receipt, 'CONFIRMED')}
                >
                  {busyId === receipt.id ? <Spinner size={13} /> : <IconCheckCircle size={13} />}تأیید
                </button>
                <button
                  className="btn btn-outline btn-sm"
                  disabled={busyId === receipt.id}
                  onClick={() => void reviewReceipt(receipt, 'REJECTED')}
                >
                  رد
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="order-search mt-4" ref={listAnchor} tabIndex={-1} style={{ scrollMarginTop: 96 }}>
        <label className="order-query">
          <IconSearch size={18} />
          <input
            type="search" name="orderSearch" autoComplete="off" maxLength={120}
            className="input"
            placeholder="کد سفارش، نام، موبایل یا محصول…"
            aria-label="جست‌وجوی سفارش"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {search && <span role="status">{loading || search.trim() !== term ? 'در حال جست‌وجو…' : listError ? '' : faNum(orders.length) + ' در این صفحه'}</span>}
      </div>
      <div className="orders-filter mt-4" style={{ gap: 10, flexWrap: 'wrap' }}>
        <Segmented<Filter>
          ariaLabel="فیلتر وضعیت سفارش"
          value={filter}
          onChange={selectFilter}
          options={
            [
              { value: 'all', label: `همه (${faNum(counts.all)})` },
              { value: 'AWAITING_PAYMENT', label: `در انتظار پرداخت (${faNum(counts.AWAITING_PAYMENT)})` },
              { value: 'PAID', label: `پرداخت‌شده (${faNum(counts.PAID)})` },
              { value: 'PREPARING', label: `در حال آماده‌سازی (${faNum(counts.PREPARING)})` },
              { value: 'RECEIPT_RECEIVED', label: `رسید دریافت شد (${faNum(counts.RECEIPT_RECEIVED)})` },
              { value: 'NEEDS_REVIEW', label: `بررسی رسید (${faNum(counts.NEEDS_REVIEW)})` },
              { value: 'EXPIRED', label: `منقضی (${faNum(counts.EXPIRED)})` },
              { value: 'SHIPPED', label: `ارسال‌شده (${faNum(counts.SHIPPED)})` },
              { value: 'COMPLETED', label: `تحویل‌شده (${faNum(counts.COMPLETED)})` },
              { value: 'CANCELLED', label: `لغوشده (${faNum(counts.CANCELLED)})` },
            ].filter(
              (item) =>
                ['all', 'AWAITING_PAYMENT', 'PAID', 'SHIPPED', 'COMPLETED', 'CANCELLED'].includes(
                  item.value,
                ) || item.value === filter || counts[item.value as Filter] > 0,
            ) as { value: Filter; label: string }[]
          }
        />
      </div>

      <div className="mt-4">
        {loading ? (
          <div className="stack">
            {[0, 1, 2].map((index) => (
              <SkeletonBlock key={index} height={96} />
            ))}
          </div>
        ) : listError ? (
          <div className="card card-pad row-between" role="alert">
            {listError}
            <button type="button" className="btn btn-outline" disabled={refreshing} onClick={() => {
              setRefreshing(true);
              refresh();
            }}>{refreshing ? 'در حال دریافت…' : 'تلاش دوباره'}</button>
          </div>
        ) : orders.length === 0 ? (
          <div className="card">
            <EmptyState
              icon={<IconBox />}
              title={unfiltered ? 'هنوز سفارشی ثبت نشده' : 'سفارشی با این فیلتر نیست'}
              description={
                unfiltered
                  ? 'یک کانال فروش وصل کنید تا سفارش‌های مشتریان را اینجا ببینید.'
                  : 'عبارت جست‌وجو یا وضعیت سفارش را تغییر دهید.'
              }
              action={
                unfiltered ? (
                  <Link href="/app/accounts" className="btn btn-primary">
                    <IconSend size={16} />
                    اتصال کانال فروش
                  </Link>
                ) : (
                  <button
                    className="btn btn-outline"
                    onClick={() => {
                      setSearch('');
                      selectFilter('all');
                    }}
                  >
                    پاک کردن فیلترها
                  </button>
                )
              }
            />
          </div>
        ) : (
          <div className="card rows-card">
            {orders.map((order) => {
              const status = STATUS[order.status];
              const busy = busyId === order.id;
              return (
                <article
                  className={`row-item ${rowFlash === order.id ? 'row-flash' : ''}`}
                  key={order.id}
                  id={`order-${order.id}`}
                >
                  <div className="row-item-in">
                    <span className="avatar avatar-brand" style={{ width: 32, height: 32 }}>
                      <IconMoney size={15} />
                    </span>

                    <div className="order-id" style={{ minWidth: 0, flex: '0 1 auto', maxWidth: 260 }}>
                      <div className="row" style={{ gap: 8 }}>
                        <strong style={{ fontSize: 'var(--fs-md)', fontWeight: 500 }} className="mono">
                          {order.code}
                        </strong>
                        <span key={order.status} className={`badge ${status.tone}`} data-updated={changedId === order.id || undefined}>
                          <span className="dot" />
                          {status.label}
                        </span>
                      </div>
                      <div className="small muted">
                        {order.customerName || 'بدون نام'} · {faDateTime(order.createdAt)}
                      </div>
                    </div>

                    <div className="order-items" style={{ minWidth: 0, flex: '0 1 auto', maxWidth: 300 }}>
                      <div className="small" style={{ lineHeight: 1.9 }}>
                        {(order.items ?? []).slice(0, 2).map((item) => (
                          <div key={item.id} className="truncate">
                            {item.title}
                            {item.spec ? ` · ${item.spec}` : ''} × {faNum(item.quantity)}
                          </div>
                        ))}
                        {(order.items ?? []).length > 2 && (
                          <div className="muted">+{faNum(order.items.length - 2)} قلم دیگر</div>
                        )}
                      </div>
                    </div>

                    <div className="row-spacer" />

                    <div className="row-stat order-total" style={{ minWidth: 96 }}>
                      <span className="row-stat-num" style={{ fontSize: 18 }}>
                        {faNum(order.total)}
                      </span>
                      <span className="small muted">تومان</span>
                    </div>

                    <div className="row order-actions" style={{ gap: 6 }}>
                      <button className="btn btn-outline btn-sm" onClick={() => setOpen(order)}>
                        جزئیات
                      </button>
                      {(NEXT[order.status] ?? []).slice(0, 1).map((action) => (
                        <button
                          key={action.to}
                          className={`btn btn-sm ${action.to === 'CANCELLED' ? 'btn-soft' : 'btn-primary'}`}
                          disabled={busy}
                          aria-busy={busy}
                          onClick={() => void changeStatus(order, action.to)}
                        >
                          {busy ? (
                            <Spinner size={13} />
                          ) : action.icon === 'send' ? (
                            <IconSend size={13} />
                          ) : (
                            <IconCheckCircle size={13} />
                          )}
                          {action.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {!loading && !listError && (hasMore || after) && (
        <nav className="row-between mt-4" aria-label="صفحه‌های سفارش">
          <button type="button" className="btn btn-outline btn-sm" disabled={!after} onClick={() => {
            returnToList.current = true;
            setPages(current => current.slice(0, -1));
          }}>صفحهٔ قبل</button>
          <span className="small" role="status">صفحهٔ {faNum(pages.length + 1)}</span>
          <button type="button" className="btn btn-outline btn-sm" disabled={!hasMore} onClick={() => {
            returnToList.current = true;
            setPages(current => [...current, orders[orders.length - 1].id]);
          }}>صفحهٔ بعد</button>
        </nav>
      )}

      <Modal portal open={Boolean(open)} onClose={() => {
        setOpen(null);
        if (params.has('order')) {
          const url = new URL(location.href);
          url.searchParams.delete('order');
          history.replaceState(null, '', url);
        }
      }} title={open ? `سفارش ${open.code}` : ''}>
        {open && (
          <div className="stack orders-modal-body" style={{ gap: 16 }}>
            <div className="row-between">
              <span key={open.status} className={`badge ${STATUS[open.status].tone}`} data-updated={changedId === open.id || undefined}>
                <span className="dot" />
                {STATUS[open.status].label}
              </span>
              <span className="small muted">{faDateTime(open.createdAt)}</span>
            </div>

            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>قلم</th>
                    <th>تعداد</th>
                    <th>قیمت</th>
                  </tr>
                </thead>
                <tbody>
                  {open.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        {item.title}
                        {item.spec ? <span className="muted"> · {item.spec}</span> : ''}
                      </td>
                      <td className="td-num">{faNum(item.quantity)}</td>
                      <td className="td-num nowrap">{item.discountedPrice!=null&&item.discountedPrice!==item.price?<><s className="muted small">{toman(item.price*item.quantity)}</s><div>{toman(item.discountedPrice*item.quantity)}</div></>:toman(item.price*item.quantity)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="stack" style={{ gap: 6, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
              <div className="row-between">
                <span className="muted">جمع اقلام</span>
                <span className="num">{toman(open.subtotal ?? open.total)}</span>
              </div>
              <div className="row-between">
                <span className="muted">هزینه ارسال</span>
                <span className="num">{toman(open.shippingCost ?? 0)}</span>
              </div>
              {(open.discount ?? 0) > 0 && (
                <div className="row-between">
                  <span className="muted">تخفیف {open.appliedDiscountCode && <b dir="ltr">{open.appliedDiscountCode}</b>}</span>
                  <span className="num">−{toman(open.discount ?? 0)}</span>
                </div>
              )}
              <div className="row-between">
                <span className="strong">مبلغ کل قابل پرداخت</span>
                <span className="strong num">{toman(open.total)}</span>
              </div>
            </div>

            <div className="card" style={{ background: 'var(--surface-2, #fafafa)' }}>
              <div className="card-body stack" style={{ gap: 8 }}>
                <div>
                  <span className="kv-k">گیرنده: </span>
                  {open.customerName || '—'}
                </div>
                <div>
                  <span className="kv-k">موبایل: </span>
                  <a className="mono" href={`tel:${open.customerPhone}`} dir="ltr">
                    {open.customerPhone || '—'}
                  </a>
                </div>
                <div>
                  <span className="kv-k">نشانی: </span>
                  <span style={{ display: 'inline-block', lineHeight: 1.9 }}>
                    {[
                      [open.province, open.city].filter(Boolean).join('، '),
                      open.street && stripPrefix(open.street, ['خیابان', 'بلوار'])
                        ? `خیابان ${stripPrefix(open.street, ['خیابان', 'بلوار'])}`
                        : '',
                      open.alley && open.alley !== 'ندارد' ? `کوچه ${stripPrefix(open.alley, ['کوچه'])}` : '',
                      open.plaque ? `پلاک ${faNum(Number(open.plaque) || open.plaque)}` : '',
                      open.unit && open.unit !== 'ندارد'
                        ? `واحد ${faNum(Number(open.unit) || open.unit)}`
                        : '',
                      open.postalCode
                        ? `کد پستی ${open.postalCode.replace(/\d/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)])}`
                        : '',
                    ]
                      .filter(Boolean)
                      .join('، ') ||
                      open.address ||
                      '—'}
                  </span>
                </div>
                {open.note && (
                  <div>
                    <span className="kv-k">یادداشت: </span>
                    {open.note}
                  </div>
                )}
                {open.paymentRefId && (
                  <div className="small muted">
                    کد پیگیری پرداخت: <span className="mono">{open.paymentRefId}</span> ·{' '}
                    {open.paymentProvider}
                  </div>
                )}
                {open.status === 'CANCELLED' && open.cancelledReason && (
                  <div className="small muted">
                    دلیل لغو:{' '}
                    {open.cancelledReason === 'expired' ? 'پرداخت انجام نشد (خودکار)' : 'توسط فروشنده'}
                  </div>
                )}
              </div>
            </div>

            {open.chatId && (
              <Link className="btn btn-outline" href={'/app/conversations?chat=' + encodeURIComponent(open.chatId)}>
                نمایش صفحه چت کاربر <IconArrowLeft size={16} />
              </Link>
            )}

            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {(NEXT[open.status] ?? []).map((action) => (
                <button
                  key={action.to}
                  className={`btn ${action.to === 'CANCELLED' ? 'btn-soft' : 'btn-primary'}`}
                  disabled={busyId === open.id}
                  aria-busy={busyId === open.id}
                  onClick={() => void changeStatus(open, action.to)}
                >
                  {busyId === open.id ? (
                    <Spinner size={14} />
                  ) : action.icon === 'send' ? (
                    <IconSend size={14} />
                  ) : (
                    <IconCheckCircle size={14} />
                  )}
                  {action.label}
                </button>
              ))}
              {open.status === 'AWAITING_PAYMENT' && (
                <span className="small muted">
                  <IconAlertCircle size={13} /> منتظر پرداخت مشتری. تا ۲۴ ساعت دیگر خودکار لغو می‌شود.
                </span>
              )}
              <Link href="/app/assistant" className="btn btn-ghost">
                <IconArrowLeft size={14} />
                دستیار
              </Link>
              <button className="btn btn-ghost" onClick={() => download(open)}>
                <IconDownload size={14} />
                فایل سفارش
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

/** خروجی متنی ساده برای پیگیری؛ بدون وابستگی به سرور. */
function download(order: Order) {
  const lines = [
    `سفارش ${order.code}`,
    `وضعیت: ${STATUS[order.status].label}`,
    `تاریخ: ${faDateTime(order.createdAt)}`,
    '',
    ...order.items.map(
      (item) =>
        `${item.title}${item.spec ? ` (${item.spec})` : ''} × ${item.quantity} = ${item.price * item.quantity} تومان`,
    ),
    '',
    ...(order.appliedDiscountCode?[`کد تخفیف: ${order.appliedDiscountCode} · ${order.discount} تومان`]:[]),
    `مبلغ کل: ${order.total} تومان`,
    `گیرنده: ${order.customerName}`,
    `موبایل: ${order.customerPhone}`,
    `نشانی: ${order.address}`,
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${order.code}.txt`;
  anchor.click();
  URL.revokeObjectURL(url);
}
