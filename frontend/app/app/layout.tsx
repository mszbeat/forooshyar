'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import Link from '@/components/navigation-link';
import { WorkspaceSiteMenu } from '@/components/site-frame';
import { BrandLogo } from '@/components/brand-logo';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { Spinner } from '@/components/ui';
import { SupportUnread,SupportLiveProvider } from '@/components/support-unread';
import { NotificationBell } from '@/components/notifications';

import { Headset, PanelRightClose, PanelRightOpen } from 'lucide-react';
import {
  IconBolt,
  IconBox,
  IconChat,
  IconDashboard,
  IconLogout,
  IconMenu,
  IconWallet,
  IconReceipt,
  IconChevronDown,
  IconSettings,
  IconSparkles,
  IconStore,
  IconUpload,
  IconUsers,
  IconX,
} from '@/components/icons';

type NavItem = { href: string; label: string; icon: typeof IconDashboard; exact?: boolean };
const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: 'فروشگاه',
    items: [
      { href: '/app', label: 'داشبورد', icon: IconDashboard, exact: true },
      { href: '/app/orders', label: 'سفارش‌ها', icon: IconReceipt },
      { href: '/app/products', label: 'محصولات و موجودی', icon: IconBox },
      { href: '/app/discounts', label: 'کدهای تخفیف', icon: IconWallet },
      { href: '/app/import', label: 'ورود از فایل', icon: IconUpload },
    ],
  },
  {
    label: 'ارتباط با مشتری',
    items: [
      { href: '/app/conversations', label: 'گفت‌وگوها', icon: IconChat },
      { href: '/app/customers', label: 'مشتریان', icon: IconUsers },
      { href: '/app/assistant', label: 'دستیار فروش', icon: IconSparkles },
      { href: '/app/automation', label: 'اتوماسیون', icon: IconBolt },
    ],
  },
  {
    label: 'مدیریت',
    items: [
      { href: '/app/accounts', label: 'کانال‌های فروش', icon: IconStore },
      { href: '/app/settings', label: 'تنظیمات فروشگاه', icon: IconSettings },
    ],
  },
];
const mobileLinks = NAV_GROUPS.flatMap((g) => g.items).filter((i) =>
  ['/app', '/app/orders', '/app/products', '/app/conversations'].includes(i.href),
);

export default function PanelLayout({ children }: { children: ReactNode }) {
  const { ready, token, shop, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [drawer, setDrawer] = useState(false);
  // جمع‌شدن منو در دسکتاپ: محتوا کل عرض را می‌گیرد. در localStorage می‌ماند.
  const [collapsed, setCollapsed] = useState(false);
  const [profile, setProfile] = useState(false);
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setDrawer(false);
        setProfile(false);
      }
    }
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, []);

  useEffect(() => {
    setCollapsed(window.localStorage.getItem('forooshyar.sidebarCollapsed') === '1');
  }, []);

  function toggleSidebar() {
    setCollapsed(!collapsed);
    window.localStorage.setItem('forooshyar.sidebarCollapsed', collapsed ? '0' : '1');
  }

  useEffect(() => {
    if (ready && !token) {
      const paymentReturn = pathname === '/app/settings' &&
        new URLSearchParams(window.location.search).has('subscription');
      router.replace((paymentReturn || pathname === '/app/ticket' || pathname === '/app/support') ? '/login?next=' + encodeURIComponent(pathname + window.location.search) : '/login');
    }
  }, [ready, token, router, pathname]);

  useEffect(() => {
    setDrawer(false);
    setProfile(false);
  }, [pathname]);

  if (!ready || !token) {
    return (
      <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', color: 'var(--brand)' }}>
        <div style={{ display: 'grid', justifyItems: 'center', gap: 12 }}>
          <Spinner size={26} />
          <span className="small muted">در حال بارگذاری پنل…</span>
        </div>
      </div>
    );
  }

  const isActive = (href: string, exact?: boolean) => (exact ? pathname === href : pathname.startsWith(href));

  const sidebar = (
    <aside className={`sidebar ${drawer ? 'open' : ''}`}>
      <Link href="/" className="brand" aria-label="سلورا — رفتن به صفحهٔ اصلی">
        <span className="brand-mark">
          <BrandLogo size={40} />
        </span>
        <div>
          <div className="brand-name">سلورا</div>
        </div>
      </Link>
      <button
        type="button"
        className="app-drawer-close"
        aria-label="بستن منو"
        onClick={() => setDrawer(false)}
      >
        <IconX size={18} />
      </button>

      <nav className="sidebar-nav" aria-label="منوی پنل فروشنده">
        {NAV_GROUPS.map((group) => (
          <div className="nav-group" key={group.label}>
            <div className="nav-label">{group.label}</div>
            {group.items.map((item) => (
              <Link
                key={item.href}
                prefetch={mobileLinks.includes(item) ? null : false}
                onFocus={()=>router.prefetch(item.href)}
                onMouseEnter={()=>router.prefetch(item.href)}
                href={item.href}
                className={`nav-item ${isActive(item.href, item.exact) ? 'active' : ''}`}
                aria-current={isActive(item.href, item.exact) ? 'page' : undefined}
                onClick={() => setDrawer(false)}
                title={collapsed ? item.label : undefined}
                aria-label={collapsed ? item.label : undefined}
              >
                <item.icon className="nav-icon" />
                <span>{item.label}</span>
              </Link>
            ))}
          </div>
        ))}
      </nav>

      <div className="sidebar-foot">
        <Link className="nav-item" href="/app/ticket" aria-current={pathname === "/app/ticket"?"page":undefined} title="تیکت‌ها">
          <Headset className="nav-icon" size={18} aria-hidden="true" />
          <span>تیکت‌ها</span><SupportUnread role="seller"/>
        </Link>
        <button
          type="button"
          className="nav-item"
          style={{
            width: '100%',
            marginTop: 8,
            background: 'none',
            border: 0,
            cursor: 'pointer',
            textAlign: 'right',
          }}
          onClick={logout}
        >
          <IconLogout className="nav-icon" />
          <span>خروج از حساب</span>
        </button>
      </div>
    </aside>
  );

  return (
    <SupportLiveProvider role="seller" accountId={shop?.id}><div className={`shell${collapsed ? ' collapsed' : ''}`}>
      <div
        className={`scrim app-scrim${drawer ? ' visible' : ''}`}
        onClick={() => setDrawer(false)}
        aria-hidden="true"
      />
      {sidebar}

      <div className="main">
        <header className="topbar">
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            style={{ display: 'none' }}
            id="nav-toggle"
            onClick={() => setDrawer(true)}
            aria-label="باز کردن منو"
          >
            <IconMenu size={18} />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            id="nav-collapse"
            onClick={toggleSidebar}
            aria-label={collapsed ? 'باز کردن منو' : 'بستن منو'}
            aria-expanded={!collapsed}
            title={collapsed ? 'باز کردن منو' : 'بستن منو'}
          >
            {collapsed ? <PanelRightOpen size={19} /> : <PanelRightClose size={19} />}
          </button>
          <style>{`@media (max-width: 900px){#nav-toggle{display:inline-flex !important} .sidebar .hide-sm{display:inline-flex !important} .topbar .topbar-heading{display:flex !important; min-width:0; flex:1 1 auto} .topbar .topbar-title{overflow:hidden; text-overflow:ellipsis; white-space:nowrap} .topbar-sub{display:none}}`}</style>

          <WorkspaceSiteMenu/>
          <div className="topbar-heading">
            <IconStore size={19} />
            {shop?.name ?? 'فروشگاه شما'}
          </div>
          <div className="topbar-actions">
            <Link href="/app/assistant" className="btn btn-soft btn-sm hide-sm">
              <IconSparkles size={15} />
              آزمایش دستیار
            </Link>
            <NotificationBell />
            <span className="topbar-divider hide-sm" aria-hidden="true" />
            <button
              type="button"
              className="topbar-user hide-sm"
              onClick={() => setProfile(!profile)}
              aria-expanded={profile}
              aria-label="منوی حساب"
            >
              <span className="avatar avatar-brand">{(shop?.name ?? 'ف').trim().charAt(0)}</span>
              <span className="topbar-user-text">
                <span className="topbar-user-name">{shop?.name ?? 'فروشگاه شما'}</span>
                <span className="topbar-user-role">مالک فروشگاه</span>
              </span>
              <IconChevronDown size={16} />
            </button>
            {profile && (
              <>
                <button
                  type="button"
                  className="fy-profile-close"
                  aria-label="بستن منوی حساب"
                  onClick={() => setProfile(false)}
                />
                <div className="fy-profile card">
                  <Link href="/app/settings" onClick={() => setProfile(false)}>
                    <IconSettings size={17} />
                    تنظیمات فروشگاه
                  </Link>
                  <button type="button" onClick={logout}>
                    <IconLogout size={17} />
                    خروج از حساب
                  </button>
                </div>
              </>
            )}
          </div>
        </header>

        <main className="page">{children}</main>
        <nav className="fy-bottom" aria-label="دسترسی سریع">
          {mobileLinks.map(({ href, label, icon: Icon, exact }) => (
            <Link key={href} href={href} aria-current={isActive(href, exact) ? 'page' : undefined}>
              <Icon size={21} />
              {href === '/app/products' ? 'محصولات' : label}
            </Link>
          ))}
          <button type="button" onClick={() => setDrawer(true)} aria-expanded={drawer}>
            <IconMenu size={21} />
            بیشتر
          </button>
        </nav>
      </div>
    </div></SupportLiveProvider>
  );
}
