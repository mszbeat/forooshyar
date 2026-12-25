'use client';

import { useEffect, useState, useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { brand } from '@/lib/brand';
import { BrandLogo } from '@/components/brand-logo';
import { AmbientBackground } from '@/components/ambient-background';
import { ThemeToggle } from '@/components/theme';
import { Menu, X, ChevronDown, LifeBuoy, PanelsTopLeft } from 'lucide-react';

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
          <ThemeToggle />
          {!authPage && (
            <>
              {!token && <Link href="/login">ورود</Link>}
              <Link className="btn btn-primary" href={token ? '/app' : '/login?mode=register'}>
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

export function SiteFooter({ compact = false }: { compact?: boolean }) {
  return (
    <footer className={'site-footer' + (compact ? ' compact' : '')}>
      <div className="footer-halo" aria-hidden="true"><div className="halo-core"/><svg viewBox="0 0 480 150" focusable="false">{Array.from({length:8},(_,i)=><ellipse key={i} cx="240" cy="75" rx={50+i*25} ry={23+i*7} style={{animationDelay:`${-i*1.35}s`}}/>)}</svg></div>
      <div className="fy-wrap">
        <Wordmark />
        <nav aria-label="پیوندهای پایین صفحه">
          <Link href="/#plans">تعرفه‌ها</Link>
          <Link href="/terms">شرایط استفاده</Link>
          <Link href="/privacy">حریم خصوصی</Link>
          <Link href="/support">
            <LifeBuoy size={16} />
            پشتیبانی
          </Link>
        </nav>
        {!compact && (
          <Link className="btn btn-outline" href="/app">
            <PanelsTopLeft size={17} />
            پنل فروشنده
          </Link>
        )}
      </div>
    </footer>
  );
}

export function SiteFrame({ children }: { children: ReactNode }) {
  const path = usePathname();
  useEffect(()=>{
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const nodes=document.querySelectorAll<HTMLElement>('.fy .fy-wrap:not(.fy-nav), .fy .plan-card, .shell .fy-metric, .adm-shell .adm-kpi');
    const observer=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){e.target.classList.add('lively-reveal');observer.unobserve(e.target)}}),{threshold:.12});nodes.forEach(node=>observer.observe(node));
    return()=>observer.disconnect();
  },[path]);
  const authPage = path === '/login' || path === '/admin/login';
  const panel =
    path === '/app' ||
    path.startsWith('/app/') ||
    ((path === '/admin' || path.startsWith('/admin/')) && path !== '/admin/login');
  return (
    <>
      <AmbientBackground />
      {panel ? (
        children
      ) : (
        <div className={authPage ? 'public-frame auth-frame' : 'public-frame'}>
          <PublicHeader authPage={authPage} />
          {children}
          <SiteFooter compact={authPage} />
        </div>
      )}
    </>
  );
}
