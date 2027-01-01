'use client';

import { useEffect, useState, useRef, type ReactNode } from 'react';
import Link from '@/components/navigation-link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { brand } from '@/lib/brand';
import { BrandLogo } from '@/components/brand-logo';
import { AmbientBackground } from '@/components/ambient-background';
import { AppearanceProvider } from '@/components/appearance-provider';
import { Menu, X, ChevronDown } from '@/components/glyphs';

const sections = [
  ['/#features', 'امکانات'],
  ['/#how', 'نحوه کار'],
  ['/#plans', 'تعرفه‌ها'],
  ['/#faq', 'سؤالات متداول'],
  ['/support', 'پشتیبانی'],
];
function Wordmark() {
  return (
    <Link className="fy-word" href="/" aria-label={`${brand.name}، خانه`}>
      <BrandLogo size={40} />
      <span className="sellora-name">
        {brand.name}
        <small dir="ltr">{brand.latin}</small>
      </span>
    </Link>
  );
}

function PublicHeader({ authPage }: { authPage: boolean }) {
  const { token } = useAuth();
  const [open, setOpen] = useState(false);
  const area = useRef<HTMLElement>(null);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!area.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        area.current?.querySelector('button')?.focus();
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <header className="fy fy-header" ref={area}>
      <div className="fy-wrap fy-nav">
        <button
          type="button"
          className="fy-menu btn btn-ghost btn-icon"
          aria-label="منوی سایت"
          aria-controls="main-links"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <X size={21} /> : <Menu size={21} />}
        </button>
        <Wordmark />
        <nav id="main-links" className={open ? 'open' : ''} aria-label="ناوبری اصلی">
          {sections.map(([url, label]) => (
            <Link key={url} href={url} onClick={() => setOpen(false)}>
              {label}
            </Link>
          ))}
        </nav>
        <div className="fy-actions">
          {!authPage && (
            <>
              {!token && <Link href="/login">ورود</Link>}
              <Link
                className={'btn btn-primary' + (!token ? ' nav-start' : '')}
                href={token ? '/app' : '/login?mode=register'}
              >
                {token ? 'پنل فروشگاه' : 'شروع رایگان'}
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

// Reuse the existing panel toolbar. A second header would displace the chat composer.
export function WorkspaceSiteMenu() {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = () => {
      if (ref.current) ref.current.open = false;
    };
    function outside(e: PointerEvent) {
      if (!ref.current?.contains(e.target as Node)) close();
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') close();
    }
    window.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointerdown', outside);
      window.removeEventListener('keydown', escape);
    };
  }, []);
  return (
    <details className="workspace-site" ref={ref}>
      <summary aria-label={`منوی سایت ${brand.name}`}>
        <BrandLogo size={30} />
        <ChevronDown size={14} />
      </summary>
      <nav aria-label="ناوبری اصلی">
        {[['/', 'صفحهٔ اصلی'], ...sections].map(([url, label]) => (
          <Link
            key={url}
            href={url}
            onClick={() => {
              if (ref.current) ref.current.open = false;
            }}
          >
            {label}
          </Link>
        ))}
      </nav>
    </details>
  );
}

export function SiteFrame({ children }: { children: ReactNode }) {
  const path = usePathname();
  const authPage = path === '/login' || path === '/admin/login';
  const panel =
    path === '/app' ||
    path.startsWith('/app/') ||
    ((path === '/admin' || path.startsWith('/admin/')) && path !== '/admin/login');
  return (
    <>
      <AppearanceProvider />
      {/* The red channel carries the neutral body. Tint only the green emission. */}
      <svg className="robot-filter" aria-hidden="true" width="0" height="0">
        <filter id="robot-light" colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">
          <feColorMatrix in="SourceGraphic" result="metal"
            values="1 0 0 0 0  1 0 0 0 0  1 0 0 0 0  0 0 0 1 0" />
          <feColorMatrix in="SourceGraphic" result="emission"
            values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -1.3 1.3 0 0 0" />
          <feFlood className="robot-tint" />
          <feComposite in2="emission" operator="in" />
          <feComposite in2="SourceAlpha" operator="in" />
          <feComposite in2="metal" operator="arithmetic" k2="1" k3="1" />
        </filter>
      </svg>
      <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute', pointerEvents: 'none' }}>
        <filter id="glass-refraction" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency=".014" numOctaves="1" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="4" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      {path !== '/' && !panel && <AmbientBackground />}
      {panel || path === '/' ? (
        children
      ) : (
        <div className={authPage ? 'public-frame auth-frame' : 'public-frame'}>
          <PublicHeader authPage={authPage} />
          {children}
        </div>
      )}
    </>
  );
}
