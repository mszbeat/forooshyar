'use client';

import {useState} from 'react';
import { usePlatformStatus } from '@/components/admin/overview-context';
import Link from '@/components/navigation-link';
import { adminApi } from '@/lib/admin';
import { SkeletonRows, Spinner, useToast } from '@/components/ui';
import { ServiceCard } from '@/components/admin/probe';
import { faNum } from '@/lib/format';
import { useAdminRealtime } from '@/lib/realtime';
import {
  IconAlertCircle, IconBolt, IconInfo, IconRefresh, IconSparkles, IconStore, IconWallet,
} from '@/components/icons';

const STATUS_FA: Record<string, string> = {
  AWAITING_PAYMENT: 'در انتظار پرداخت',
  RECEIPT_RECEIVED: 'رسید دریافت شد',
  NEEDS_REVIEW: 'نیاز به بررسی',
  PREPARING: 'در حال آماده‌سازی',
  EXPIRED: 'منقضی',
  PAID: 'پرداخت‌شده',
  SHIPPED: 'ارسال‌شده',
  COMPLETED: 'تکمیل‌شده',
  CANCELLED: 'لغو‌شده',
};

function ago(iso: string | null): string {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return 'همین حالا';
  if (minutes < 60) return `${faNum(minutes)} دقیقه پیش`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${faNum(hours)} ساعت پیش`;
  return `${faNum(Math.round(hours / 24))} روز پیش`;
}

export default function AdminOverviewPage() {
  const toast = useToast();
  const { data, busy, error, load } = usePlatformStatus();

  // اتاق کنترل زنده: سفارش/پیام تازه یا تغییر تنظیمات، شمارنده‌ها را بی‌درنگ
  // تازه می‌کند — بدون رفرش و بدون polling سنگین.
  useAdminRealtime(['order', 'chat', 'settings', 'product', 'stock'], () => { void load(); });

  const [restarting, setRestarting] = useState(false);
  async function restart() {
    if (restarting) return;
    if (!window.confirm('سرویس ری‌استارت می‌شود و چند ثانیه قطع خواهد بود. ادامه می‌دهید؟')) return;
    setRestarting(true);
    try {
      await adminApi.restart();
      toast.success('ری‌استارت شد', 'سرویس در حال بالا آمدن است؛ چند ثانیه بعد دوباره تلاش کنید.');
    } catch (problem) {
      toast.error('انجام نشد', problem instanceof Error ? problem.message : 'خطای نامشخص');
    } finally { setRestarting(false); }
  }

  if (!data) {
    return (
      <section className="card card-pad">
        {error ? (
          <div style={{ display: 'grid', gap: 10, justifyItems: 'start' }}>
            <div className="adm-note bad"><IconAlertCircle size={16} /><span>{error}</span></div>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => void load()} disabled={busy}>
              <IconRefresh size={14} />
              تلاش دوباره
            </button>
          </div>
        ) : (
          <SkeletonRows rows={6} />
        )}
      </section>
    );
  }

  const { counts, services, runtime } = data;

  return (
    <>
      {error && <div role="alert" className="adm-note bad">{error}<button className="btn btn-outline" onClick={load} disabled={busy}>تلاش دوباره</button></div>}
      {/* بخش‌هایی که روی سرور خطا داده‌اند: بقیه‌ی صفحه می‌آید و اینجا دلیل
          واقعی (کد خطا یا پیام دیتابیس) دیده می‌شود، نه یک «خطای غیرمنتظره». */}
      {data.problems && data.problems.length > 0 && (
        <div className="adm-note bad" role="alert">
          <IconAlertCircle size={16} />
          <div style={{ display: 'grid', gap: 6 }}>
            <span>
              بخشی از آمار موقتاً در دسترس نیست؛ بقیه‌ی اعداد طبیعی است و صفحه قابل استفاده است.
            </span>
            <ul style={{ display: 'grid', gap: 3, margin: 0, paddingInlineStart: 16 }}>
              {data.problems.map(problem => (
                <li key={problem.scope} style={{ fontSize: 12 }}>
                  {problem.message}
                </li>
              ))}
            </ul>
            <div>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => void load()} disabled={busy}>
                <IconRefresh size={14} />
                تلاش دوباره
              </button>
            </div>
          </div>
        </div>
      )}

      {data.restartRequired.length > 0 && (
        <div className="adm-note warn">
          <IconAlertCircle size={16} />
          <div style={{ display: 'grid', gap: 6 }}>
            <span>
              این تنظیم ذخیره شده است ولی چون اتصالش پیش از بوت ساخته می‌شود، تا ری‌استارت اثر قطعی ندارد:
              <b> {data.restartRequired.join('، ')}</b> — بقیه‌ی تنظیمات بدون ری‌استارت اعمال شده‌اند.
            </span>
            <div>
              <button type="button" className="btn btn-warn btn-sm" aria-busy={restarting} disabled={restarting} onClick={() => void restart()}>{restarting && <Spinner size={15}/>}ری‌استارت سرویس</button>
            </div>
          </div>
        </div>
      )}

      <section className="adm-kpis">
        <div className="adm-kpi">
          <span className="lb">فروشگاه‌ها</span>
          <span className="vl num">{faNum(counts.shops)}</span>
          <span className="ft">{faNum(counts.users)} کاربر</span>
        </div>
        <div className="adm-kpi">
          <span className="lb">محصولات</span>
          <span className="vl num">{faNum(counts.products)}</span>
          <span className="ft">{faNum(counts.variants)} تنوع</span>
        </div>
        <div className="adm-kpi">
          <span className="lb">سفارش‌ها</span>
          <span className="vl num">{faNum(counts.orders)}</span>
          <span className="ft">{data.ordersByStatus.map(row => `${STATUS_FA[row.status] ?? row.status}: ${faNum(row.count)}`).slice(0, 2).join(' · ') || 'بدون سفارش'}</span>
        </div>
        <div className="adm-kpi k-ok">
          <span className="lb">گفتگوهای ربات</span>
          <span className="vl num">{faNum(counts.conversations)}</span>
          <span className="ft">{faNum(counts.messages)} پیام</span>
        </div>
        <div className={`adm-kpi ${counts.waiting > 0 ? 'k-warn' : ''}`}>
          <span className="lb">در انتظار شارژ</span>
          <span className="vl num">{faNum(counts.waiting)}</span>
          <span className="ft">درخواست موجودی</span>
        </div>
        <div className="adm-kpi">
          <span className="lb">زمان فعالیت</span>
          <span className="vl num">{faNum(Math.floor(runtime.uptimeSec / 60))}<small style={{ fontSize: 12, fontWeight: 600 }}> دقیقه</small></span>
          <span className="ft ltr">node {runtime.node} · {faNum(runtime.memoryMb)}MB</span>
        </div>
      </section>

      <div className="grid g-2" style={{ gap: 14 }}>
        <ServiceCard
          title="مدل هوش مصنوعی"
          subtitle="پاسخ به سؤال‌هایی که موتور قاعده‌محور نمی‌فهمد"
          icon={<IconSparkles size={15} />}
          status={services.ai.ready ? 'READY' : services.ai.enabled ? 'WAIT' : 'OFF'}
          statusTone={services.ai.ready ? 'on' : services.ai.enabled ? 'warn' : 'off'}
          meta={[
            { label: 'مدل', value: services.ai.model },
            { label: 'درگاه', value: services.ai.provider.replace(/^https?:\/\//, '') },
            { label: 'دلیل', value: services.ai.reason || 'آماده' },
          ]}
          onProbe={async () => {
            const probe = await adminApi.probeAi();
            return {
              tone: probe.ok ? 'ok' : 'bad',
              lines: [
                { label: 'مدل', value: probe.model },
                { label: 'زمان پاسخ', value: `${probe.latencyMs}ms` },
                ...(probe.sample ? [{ label: 'نمونه پاسخ', value: probe.sample.slice(0, 80) }] : []),
              ],
              error: probe.ok ? undefined : probe.error,
            };
          }}
          footer={<Link className="btn btn-ghost btn-sm" href="/admin/ai">تنظیمات مدل</Link>}
        />

        <ServiceCard
          title="ربات تلگرام"
          subtitle="webhook و پیام‌های مشتری"
          icon={<IconBolt size={15} />}
          status={services.telegram.configured ? 'ONLINE' : 'OFF'}
          statusTone={services.telegram.configured ? 'on' : 'off'}
          meta={[
            { label: 'آدرس Bot API', value: services.telegram.baseUrl.replace(/^https?:\/\//, '') },
            { label: 'سکرت webhook', value: services.telegram.webhookSecretSet ? 'تنظیم شده' : 'ندارد' },
            { label: 'آدرس عمومی', value: services.telegram.publicUrl || 'حدس از هدر درخواست' },
          ]}
          onProbe={async () => {
            const probe = await adminApi.probeTelegram();
            return {
              tone: probe.ok ? 'ok' : 'bad',
              lines: [
                { label: 'بات', value: probe.bot ? `@${probe.bot.username ?? probe.bot.id}` : '—' },
                { label: 'webhook', value: probe.webhook?.url || 'ثبت نشده' },
                { label: 'در صف', value: String(probe.webhook?.pending ?? 0) },
              ],
              error: probe.error ?? probe.webhook?.lastError ?? undefined,
            };
          }}
          footer={<Link className="btn btn-ghost btn-sm" href="/admin/telegram">تنظیمات ربات</Link>}
        />

        <ServiceCard
          title="دیتابیس"
          subtitle="PostgreSQL — منبع حقیقت قیمت و موجودی"
          icon={<IconStore size={15} />}
          status={services.database ? `${services.database.latencyMs}ms` : 'DOWN'}
          statusTone={services.database ? 'on' : 'off'}
          meta={[
            { label: 'نسخه', value: services.database?.version ?? '—' },
            { label: 'حجم', value: services.database?.size ?? '—' },
            { label: 'جدول‌ها', value: faNum(services.database?.tables ?? 0) },
            { label: 'آخرین مهاجرت', value: services.database?.migrations[0]?.name ?? '—' },
          ]}
          onProbe={async () => {
            const probe = await adminApi.probeDatabase();
            return probe.ok
              ? {
                  tone: 'ok',
                  lines: [
                    { label: 'زمان اتصال', value: `${probe.latencyMs}ms` },
                    { label: 'نسخه', value: probe.version },
                    { label: 'محصولات', value: faNum(probe.products) },
                  ],
                }
              : { tone: 'bad', lines: [{ label: 'زمان', value: `${probe.latencyMs}ms` }], error: probe.error };
          }}
          footer={<Link className="btn btn-ghost btn-sm" href="/admin/database">تنظیمات اتصال</Link>}
        />

        <ServiceCard
          title="پرداخت"
          subtitle={services.payment.provider === 'zarinpal' ? 'درگاه زرین‌پال فعال' : 'حالت آزمایشی (بدون جابه‌جایی پول)'}
          icon={<IconWallet size={15} />}
          status={services.payment.provider === 'zarinpal' ? 'LIVE' : 'SANDBOX'}
          statusTone={services.payment.provider === 'zarinpal' ? 'on' : 'warn'}
          meta={[
            { label: 'ارائه‌دهنده', value: services.payment.provider },
            { label: 'کش', value: services.cache.enabled ? 'فعال' : 'خاموش' },
            { label: 'محیط', value: runtime.env },
          ]}
          footer={<Link className="btn btn-ghost btn-sm" href="/admin/payments">تنظیمات پرداخت</Link>}
        />
      </div>

      <div className="grid g-2" style={{ gap: 14 }}>
        <section className="card" style={{ overflow: 'hidden' }}>
          <div className="card-head">
            <div>
              <div className="card-title">آخرین فروشگاه‌ها</div>
              <div className="card-desc">شش فروشگاه تازه‌ساخته‌شده</div>
            </div>
            <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={load} disabled={busy} aria-label="بازخوانی">
              {busy ? <Spinner size={14} /> : <IconRefresh size={14} />}
            </button>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="adm-table">
              <thead>
                <tr>
                  <th>فروشگاه</th>
                  <th className="hide-sm">مالک</th>
                  <th>محصول</th>
                  <th>سفارش</th>
                  <th>ربات</th>
                </tr>
              </thead>
              <tbody>
                {data.recentShops.length === 0 && (
                  <tr><td colSpan={5} className="muted small">هنوز فروشگاهی ثبت نشده است.</td></tr>
                )}
                {data.recentShops.map(shop => (
                  <tr key={shop.id}>
                    <td>
                      <div style={{ fontWeight: 700 }}>{shop.name}</div>
                      <div className="small muted">{ago(shop.createdAt)}</div>
                    </td>
                    <td className="mono hide-sm">{shop.owner}</td>
                    <td className="num">{faNum(shop.products)}</td>
                    <td className="num">{faNum(shop.orders)}</td>
                    <td>
                      {shop.bot
                        ? <span className="adm-pipe on" style={{ padding: '2px 8px' }}><i />{shop.ownerLinked ? 'متصل' : 'بدون مالک'}</span>
                        : <span className="adm-pipe" style={{ padding: '2px 8px' }}><i />—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card" style={{ overflow: 'hidden' }}>
          <div className="card-head">
            <div>
              <div className="card-title">دفتر گردش</div>
              <div className="card-desc">۱۲ رویداد آخر — خواندن، نوشتن، خطا و تغییر تنظیمات</div>
            </div>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="adm-table">
              <thead>
                <tr>
                  <th>اکشن</th>
                  <th className="hide-sm">مسیر</th>
                  <th>کد</th>
                  <th>زمان</th>
                </tr>
              </thead>
              <tbody>
                {data.recentAudit.map(row => (
                  <tr key={row.id}>
                    <td className="act">{row.action}</td>
                    <td className="path hide-sm" dir="ltr">{row.path}</td>
                    <td>
                      <span className={`dotst${row.success ? '' : ' bad'}`}><i />{row.statusCode}</span>
                    </td>
                    <td className="small muted">{ago(row.at)}</td>
                  </tr>
                ))}
                {data.recentAudit.length === 0 && (
                  <tr><td colSpan={4} className="muted small">رویدادی ثبت نشده است.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div className="adm-note">
        <IconInfo size={16} />
        <span>
          پنل ادمین تنظیمات سطح پلتفرم را نگه می‌دارد، نه داده‌ی یک فروشگاه. برای دیدن پنل یک فروشنده از
          {' '}<Link className="notif-link" href="/app">پنل فروشنده</Link> استفاده کنید؛ حساب ادمین به‌طور عمدی فروشگاه ندارد.
        </span>
      </div>
    </>
  );
}
