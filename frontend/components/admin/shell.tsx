'use client';
import { AmbientBackground } from '@/components/ambient-background';

import { useOverview, OverviewContext } from './overview-context';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import Link from '@/components/navigation-link';
import { usePathname, useRouter } from 'next/navigation';
import { adminApi, adminToken, AdminError, type AdminIdentity } from '@/lib/admin';
import { Spinner } from '@/components/ui';
import { WorkspaceSiteMenu } from '@/components/site-frame';
import { BrandLogo } from '@/components/brand-logo';
import { SupportUnread,SupportLiveProvider } from '@/components/support-unread';
import { CommandPalette } from '@/components/command-palette';
import { Palette } from '@/components/glyphs';
import {
  IconAlertCircle, IconBolt, IconChat, IconDashboard, IconIntegration, IconPlans, IconAccount, IconOtp, IconDatabase, IconLogout, IconMenu, IconShield,
  IconSparkles, IconStore, IconTelegram, IconWallet, IconX,
} from '@/components/icons';

const NAV = [
  { href: '/admin', label: 'نمای کلی', icon: IconDashboard, exact: true, note: 'overview' },
  { href: '/admin/appearance', label: 'ظاهر و رنگ‌ها', icon: Palette, note: 'appearance' },
  { href: '/admin/support', label: 'تیکت‌ها و پشتیبانی', icon: IconChat, note: 'support' },
  { href: '/admin/shops', label: 'فروشگاه‌ها', icon: IconStore, note: 'shops' },
  { href: '/admin/ai', label: 'هوش مصنوعی', icon: IconSparkles, note: 'ai' },
  { href: '/admin/telegram', label: 'تلگرام و ربات', icon: IconTelegram, note: 'telegram' },
  { href: '/admin/messengers', label: 'پیام‌رسان‌های ایرانی', icon: IconChat, note: 'messengers' },
  { href: '/admin/integrations', label: 'یکپارچه‌سازی‌ها', icon: IconIntegration, note: 'integrations' },
  { href: '/admin/payments', label: 'پرداخت', icon: IconWallet, note: 'payments' },
  { href: '/admin/otp', label: 'SMS و OTP', icon: IconOtp, note: 'otp' },
  { href: '/admin/plans', label: 'پلن‌ها', icon: IconPlans, note: 'plans' },
  { href: '/admin/database', label: 'دیتابیس', icon: IconDatabase, note: 'database' },
  { href: '/admin/system', label: 'سیستم و امنیت', icon: IconShield, note: 'system' },
  { href: '/admin/account', label: 'حساب ادمین', icon: IconAccount, note: 'account' },
];

const NAV_GROUPS = [
  {label:'مدیریت و ارتباط', notes:['overview','shops','appearance','support']},
  {label:'اشتراک و پرداخت', notes:['plans','payments']},
  {label:'کانال‌ها و هوش مصنوعی', notes:['ai','telegram','messengers','integrations','otp']},
  {label:'زیرساخت و امنیت', notes:['database','system','account']},
].map(g=>({label:g.label,items:g.notes.flatMap(n=>NAV.filter(i=>i.note===n))}));
const TITLES: Record<string, { title: string; crumb: string }> = {
  '/admin': { title: 'نمای کلی پلتفرم', crumb: 'CONTROL ROOM' },
  '/admin/appearance': {title:'ظاهر و رنگ‌ها',crumb:'APPEARANCE'},
  '/admin/support': {title:'مرکز پشتیبانی',crumb:'SUPPORT'},
  '/admin/shops': { title: 'مدیریت فروشگاه‌ها', crumb: 'SHOPS · ACCOUNTS' },
  '/admin/ai': { title: 'مدل هوش مصنوعی', crumb: 'AI · MODEL ROUTING' },
  '/admin/telegram': { title: 'تلگرام و ربات', crumb: 'BOT · WEBHOOK' },
  '/admin/messengers': { title: 'پیام‌رسان‌های ایرانی', crumb: 'BALE · RUBIKA · SHARED BOT' },
  '/admin/integrations': { title: 'یکپارچه‌سازی‌ها', crumb: 'اتصال اینستاگرام' },
  '/admin/payments': { title: 'درگاه پرداخت', crumb: 'PAYMENTS' },
  '/admin/otp': { title: 'پیامک و OTP', crumb: 'OTP' },
  '/admin/plans': { title: 'پلن‌های اشتراک', crumb: 'PLANS · BILLING' },
  '/admin/database': { title: 'دیتابیس', crumb: 'POSTGRES · PERSISTENCE' },
  '/admin/system': { title: 'سیستم و امنیت', crumb: 'SYSTEM · CORS · CACHE' },
  '/admin/account': { title: 'حساب ادمین', crumb: 'ACCOUNT · SECURITY' },
};

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [admin, setAdmin] = useState<AdminIdentity | null>(null);
  // منوی موبایل به‌شکل کشویی کامل؛ دسکتاپ فقط بین منوی کامل و ریل آیکن جابه‌جا می‌شود.
  const [navOpen, setNavOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try { setCollapsed(window.localStorage.getItem('forooshyar.adminSidebarCollapsed') === '1'); } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    if (!navOpen) return;
    function close(e:KeyboardEvent) { if(e.key==='Escape') setNavOpen(false); }
    document.addEventListener('keydown',close);
    return () => document.removeEventListener('keydown',close);
  },[navOpen]);
  const toggleCollapsed = () => setCollapsed(current => {
    const next = !current;
    try { window.localStorage.setItem('forooshyar.adminSidebarCollapsed', next ? '1' : '0'); } catch { /* ignore */ }
    return next;
  });
  const [state, setState] = useState<'loading' | 'ready' | 'out'>('loading');
  const status = useOverview();
  const overview = status.data;
  useEffect(() => {
    if (pathname === '/admin') status.load();
  }, [pathname, status.load]);

  useEffect(() => {
    if (!adminToken.get()) { setState('out'); router.replace('/admin/login'); return; }
    adminApi.me()
      .then(identity => { if(identity.mustChangePassword){setState('out');router.replace('/admin/login');return}setAdmin(identity); setState('ready'); })
      .catch((problem: unknown) => {
        if (problem instanceof AdminError && problem.status === 401) { setState('out'); router.replace('/admin/login'); }
        else setState('ready');
      });
  }, [router]);

  if (state !== 'ready') {
    return (
      <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', color: 'var(--brand)' }}>
        <div style={{ display: 'grid', justifyItems: 'center', gap: 12 }}>
          <Spinner size={24} />
          <span className="small muted">در حال باز کردن اتاق کنترل…</span>
        </div>
      </div>
    );
  }

  const meta = TITLES[pathname] ?? { title: 'پنل ادمین', crumb: 'ADMIN' };
  const ai = overview?.services.ai;
  const bot = overview?.services.telegram;
  const db = overview?.services.database;

  return (
    <SupportLiveProvider role="admin" accountId={admin?.id}><div className={`adm-shell${navOpen ? ' nav-open' : ''}${collapsed ? ' collapsed' : ''}`}>
      <AmbientBackground />
      {/* در موبایل، لایه‌ی تاریک پشت منو؛ با لمس بیرون بسته می‌شود. */}
      <button
        type="button" className="adm-scrim" aria-label="بستن منو"
        onClick={() => setNavOpen(false)} tabIndex={navOpen ? 0 : -1}
      />
      <aside className="adm-side">
        <div className="adm-brand">
          <span className="glyph"><BrandLogo size={38} /></span>
          <div>
            <div className="nm">سلورا</div>
            <div className="rl">مدیریت سامانه</div>
          </div>
          <button
            type="button" className="adm-nav-toggle btn btn-ghost btn-icon btn-sm"
            aria-label={navOpen ? 'بستن منو' : 'باز کردن منو'} aria-expanded={navOpen}
            onClick={() => setNavOpen(open => !open)}
          >
            {navOpen ? <IconX size={17} /> : <IconMenu size={17} />}
          </button>
        </div>

        <nav className="adm-nav" aria-label="مدیریت سامانه">
          {NAV_GROUPS.map(group=><div key={group.label}>
          <div className="adm-nav-lab">{group.label}</div>
          {group.items.map(item => {
            const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link key={item.href} href={item.href} aria-current={active?"page":undefined} className={`adm-nav-item${active ? ' active' : ''}`} title={collapsed ? item.label : undefined} aria-label={collapsed ? item.label : undefined} onClick={() => setNavOpen(false)}>
                <Icon size={18} />
                <span>{item.label}</span>{item.note==='support'&&<SupportUnread role="admin"/>}

              </Link>
            );
          })}</div>)}
          <div className="adm-nav-lab">دسترسی سریع</div>
          <Link href="/app" className="adm-nav-item" title={collapsed ? 'پنل فروشنده' : undefined} aria-label={collapsed ? 'پنل فروشنده' : undefined} onClick={() => setNavOpen(false)}>
            <IconStore size={16} />
            <span>پنل فروشنده</span>
          </Link>
          <Link href="/" className="adm-nav-item" title={collapsed ? 'سایت اصلی' : undefined} aria-label={collapsed ? 'سایت اصلی' : undefined} onClick={() => setNavOpen(false)}>
            <IconDashboard size={16} />
            <span>سایت اصلی</span>
          </Link>
        </nav>

        <div className="adm-side-foot">
          {/* یک کارتِ واحد با سه ردیف هم‌عرض: قبلاً سه کارت جداگانه بود که هرکدام
              عرض خودش را می‌گرفت و از لبه‌ی سایدبار بیرون می‌زد. */}
          <div className="adm-status" role="status" aria-label="وضعیت سرویس‌ها">
            <div className="row0">
              <span className="ico"><IconSparkles size={13} /></span>
              <span className="nm">مدل زبانی</span>
              <span className={`vl ${ai?.ready ? 'on' : ai?.enabled ? '' : 'off'}`}>
                {ai?.ready ? 'READY' : ai?.enabled ? 'WAIT' : 'OFF'}
              </span>
            </div>
            <div className="row0">
              <span className="ico" style={bot?.configured ? undefined : { color: '#f3ccc5' }}><IconBolt size={13} /></span>
              <span className="nm">ربات تلگرام</span>
              <span className={`vl ${bot?.configured ? 'on' : 'off'}`}>{bot?.configured ? 'ONLINE' : 'OFF'}</span>
            </div>
            <div className="row0">
              <span className="ico" style={db ? undefined : { color: '#f3ccc5' }}><IconDatabase size={13} /></span>
              <span className="nm">دیتابیس</span>
              <span className={`vl ${db ? 'on' : 'off'}`}>{db ? `${db.latencyMs}ms` : 'DOWN'}</span>
            </div>
          </div>

          <div className="adm-ident">
            <span className="av">{(admin?.name || 'AD').slice(0, 2)}</span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700 }}>{admin?.name || 'مدیر سامانه'}</div>
              <div className="em">{admin?.email ?? ''}</div>
            </div>
            <button
              type="button" className="btn btn-ghost btn-icon btn-sm" style={{ marginInlineStart: 'auto', color: 'inherit' }}
              aria-label="خروج" title="خروج از پنل ادمین"
              onClick={() => { adminToken.clear(); router.replace('/admin/login'); }}
            >
              <IconLogout size={15} />
            </button>
          </div>
        </div>
      </aside>

      <main className="adm-main">
        <header className="adm-top">
          <button
            type="button" className="adm-desktop-menu-toggle"
            aria-label={collapsed ? 'نمایش کامل منو' : 'نمایش منو به‌شکل آیکن'}
            aria-pressed={collapsed}
            title={collapsed ? 'نمایش کامل منو' : 'نمایش منو به‌شکل آیکن'}
            onClick={toggleCollapsed}
          ><IconMenu size={17} /></button>
          <button
            type="button" className="adm-mobile-menu btn btn-ghost btn-icon btn-sm"
            aria-label="باز کردن منوی ادمین" aria-expanded={navOpen}
            onClick={() => setNavOpen(open => !open)}
          >
            {navOpen ? <IconX size={17} /> : <IconMenu size={17} />}
          </button>
          <WorkspaceSiteMenu/>
          <div className="adm-top-title">

            <h1>{meta.title}</h1>
          </div>
          <div className="sp">
            <CommandPalette groups={NAV_GROUPS} />
            <span className={`adm-pipe ${ai?.ready ? 'on' : ai?.enabled ? 'warn' : 'off'}`}>
              <i /><span className="mono">AI</span>
            </span>
            <span className={`adm-pipe ${bot?.configured ? 'on' : 'off'}`}><i /><span className="mono">BOT</span></span>
            <span className={`adm-pipe ${db ? 'on' : 'off'}`}><i /><span className="mono">DB</span></span>
            {overview && overview.restartRequired.length > 0 && (
              <span className="adm-pipe warn"><i /><IconAlertCircle size={12} /> نیازمند ری‌استارت</span>
            )}
          </div>
        </header>
        <div className="adm-body"><OverviewContext.Provider value={status}>{children}</OverviewContext.Provider></div>
      </main>
    </div></SupportLiveProvider>
  );
}
