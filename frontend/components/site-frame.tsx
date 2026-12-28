'use client';

import { useEffect, useState, useRef, type ReactNode } from 'react';
import Link from '@/components/navigation-link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { brand } from '@/lib/brand';
import { BrandLogo } from '@/components/brand-logo';
import { AmbientBackground } from '@/components/ambient-background';
import { AppearanceProvider } from '@/components/appearance-provider';
import { SupportContactLinks, useSupportContacts } from '@/components/support-contacts';
import { Menu, X, ChevronDown, LifeBuoy, ArrowUpLeft } from 'lucide-react';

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
              <Link className={'btn btn-primary'+(!token?' nav-start':'')} href={token ? '/app' : '/login?mode=register'}>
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

export function SiteFooter() {
  const {contacts}=useSupportContacts();
  const links = [
    { title: 'سلورا', items: [['/#features','امکانات'],['/#how','نحوه کار'],['/#plans','تعرفه‌ها']] },
    { title: 'پشتیبانی', items: [['/support','راهنما و پشتیبانی'],['/#faq','سؤالات متداول'],['/support?contact=1','تماس با ما']] },
    { title: 'حساب کاربری', items: [['/login','ورود به حساب'],['/login?mode=register','ساخت فروشگاه'],['/app/ticket','تیکت‌های من']] },
  ];
  return (
    <footer className="site-footer home-footer">
      <div className="footer-halo" aria-hidden="true"><div className="halo-core"/><svg viewBox="0 0 480 380" focusable="false">{Array.from({length:9},(_,i)=><ellipse key={i} cx="240" cy="190" rx={55+i*20} ry={45+i*13} style={{animationDelay:`${-i*1.35}s`}}/>)}</svg></div>
      <div className="footer-content fy-wrap">
        <div className="footer-grid">
          <div className="footer-brand">
            <Link href="/" className="fy-word" aria-label="سلورا، خانه"><img loading="lazy" decoding="async" src={brand.logo.dark} width="52" height="52" alt=""/><span className="sellora-name">{brand.name}<small dir="ltr">{brand.latin}</small></span></Link>
            <h2>فروش بیشتر، با هر گفت‌وگو</h2>
            <p>با دستیار هوشمند سلورا، پیام‌ها، سفارش‌ها و موجودی فروشگاه خود را در یک جا مدیریت کنید.</p>
            <Link className="footer-contact" href="/support?contact=1"><LifeBuoy size={20}/><span><strong>با ما در ارتباط باشید</strong><small>پشتیبانی و ثبت درخواست</small></span><ArrowUpLeft size={17}/></Link>
          </div>
          {links.map(group=><nav key={group.title} aria-label={group.title}><h3>{group.title}</h3>{group.items.map(([href,label])=><Link key={label} href={href}>{label}</Link>)}{group.title==='پشتیبانی'&&<SupportContactLinks contacts={contacts} compact/>}</nav>)}
        </div>
        <div className="footer-bottom"><span>© سلورا — تمامی حقوق محفوظ است.</span><nav aria-label="قوانین"><Link href="/terms">شرایط استفاده</Link><Link href="/privacy">حریم خصوصی</Link></nav></div>
      </div>
    </footer>
  );
}

export function SiteFrame({ children }: { children: ReactNode }) {
  const path = usePathname();
  useEffect(()=>{
    if(path!=='/' || !('IntersectionObserver' in window)) return;
    const nodes=document.querySelectorAll<HTMLElement>('.fy-art, .fy-channels, .sellora-upgrade, .home-footer, .fy-how, .fy-demo, #plans');
    const observer=new IntersectionObserver(entries=>{
      for (const {target,isIntersecting} of entries) {
        target.toggleAttribute('data-in-view', isIntersecting);
        if (isIntersecting) target.setAttribute('data-seen','');
      }
    },{threshold:0});
    nodes.forEach(node=>observer.observe(node));
    return()=>observer.disconnect();
  },[path]);
  const authPage = path === '/login' || path === '/admin/login';
  const panel =
    path === '/app' ||
    path.startsWith('/app/') ||
    ((path === '/admin' || path.startsWith('/admin/')) && path !== '/admin/login');
  return (
    <>
      <AppearanceProvider />
      <AmbientBackground />
      {panel ? (
        children
      ) : (
        <div className={authPage ? 'public-frame auth-frame' : 'public-frame'}>
          <PublicHeader authPage={authPage} />
          {children}
          {path === '/' && <SiteFooter />}
        </div>
      )}
    </>
  );
}
