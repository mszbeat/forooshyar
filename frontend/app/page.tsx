'use client';
import Link from 'next/link';
import { useState } from 'react';
import {
  IconChat,
  IconCheck,
  IconBox,
  IconStore,
  IconPlus,
  IconMenu,
  IconX,
  IconCheckCircle,
  IconBolt,
} from '@/components/icons';
import { BrandLogo } from '@/components/brand-logo';
import { ThemeToggle } from '@/components/theme';
import { PlatformIcon } from '@/components/platform-icon';
import { LandingPlans } from '@/components/landing-plans';
import { faqs, faqJsonLd } from '@/lib/faq';
import { useAuth } from '@/lib/auth';

const examples = [
  [
    'قیمت و موجودی',
    'هودی یاسی سایز مدیوم دارید؟',
    'بله، ۳ عدد از سایز مدیوم موجوده. قیمتش ۸۹۰٬۰۰۰ تومنه. براتون ثبت کنم؟',
    'کاتالوگ محصولات',
  ],
  [
    'روش ارسال',
    'سفارش من کی می‌رسه؟',
    'برای تهران پیک داریم و می‌تونه امروز به دستتون برسه. ارسال پستی بین ۲ تا ۴ روز کاری طول می‌کشه.',
    'روش‌های ارسال',
  ],
  [
    'ارجاع به فروشنده',
    'می‌شه برام گلدوزی اختصاصی انجام بدید؟',
    'برای گلدوزی سفارشی باید با کارگاه هماهنگ کنیم. پیامتون رو به فروشنده می‌سپرم تا همین‌جا راهنمایی‌تون کنه.',
    'ارجاع به فروشنده',
  ],
];
const flow = [
  [IconBox, 'کاتالوگ را وارد کنید', 'قیمت، رنگ، سایز و موجودی را دستی یا با فایل اکسل ثبت کنید.'],
  [IconChat, 'پاسخ‌ها را امتحان کنید', 'لحن، ساعت کار و شرایط ارسال را مشخص کنید و چند سؤال واقعی بپرسید.'],
  [
    IconStore,
    'کانال فروش را وصل کنید',
    'پیام‌ها را از پنل دنبال کنید و هر زمان که لازم بود، خودتان پاسخ بدهید.',
  ],
] as const;
const nav = [
  ['#features', 'امکانات'],
  ['#how', 'نحوه کار'],
  ['#plans', 'تعرفه‌ها'],
  ['#faq', 'سوالات متداول'],
  ['/support', 'پشتیبانی'],
];
export default function Home() {
  const [menu, setMenu] = useState(false);
  const [topic, setTopic] = useState(0);
  const { token } = useAuth();
  const start = token ? '/app' : '/login?mode=register';
  const [label, question, answer, source] = examples[topic];
  const brand = (
    <Link className="fy-word" href="/" aria-label="فروش‌یار، خانه">
      <BrandLogo size={44} />
      فروش‌یار
    </Link>
  );
  return (
    <div className="land fy">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd()) }} />
      <header className="fy-header">
        <div className="fy-wrap fy-nav">
          <button
            className="fy-menu btn btn-ghost btn-icon"
            aria-label="منوی سایت"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            {menu ? <IconX /> : <IconMenu />}
          </button>
          {brand}
          <nav className={menu ? 'open' : ''} aria-label="ناوبری اصلی">
            {nav.map(([url, text]) => (
              <Link key={url} href={url} onClick={() => setMenu(false)}>
                {text}
              </Link>
            ))}
          </nav>
          <div className="fy-actions">
            <ThemeToggle />
            {!token && <Link href="/login">ورود</Link>}
            <Link className="btn btn-primary" href={start}>
              {token ? 'پنل فروشگاه' : 'شروع رایگان'}
            </Link>
          </div>
        </div>
      </header>
      <main>
        <div className="fy-sky">
          <section className="fy-wrap fy-intro">
            <div className="fy-copy">
              <div className="fy-kicker">
                <IconBolt size={17} /> دستیار هوشمند فروش
              </div>
              <h1>
                فروش بیشتر،
                <br />
                <span>با هر گفت‌وگو</span>
              </h1>
              <p>
                فروش‌یار پیام‌های مشتریان را به فارسی جواب می‌دهد، قیمت و موجودی را از فروشگاه شما می‌خواند و
                سفارش را در همان گفت‌وگو ثبت می‌کند.
              </p>
              <div className="fy-buttons">
                <Link className="btn btn-primary" href={start}>
                  <IconStore size={20} />
                  {token ? 'رفتن به پنل' : 'ساخت فروشگاه رایگان'}
                </Link>
                <a className="btn btn-outline" href="#features">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
                    <path d="M10 8l6 4-6 4z" fill="currentColor" />
                  </svg>
                  دیدن دمو
                </a>
              </div>
              <div className="fy-terms">
                <IconCheck size={17} />۶ روز استفاده رایگان <i />
                <IconCheck size={17} />
                بدون نیاز به کارت بانکی
              </div>
            </div>
            <div className="fy-art" aria-label="نمونهٔ پاسخ خودکار و ثبت سفارش">
              <div className="fy-ring one" />
              <div className="fy-ring two" />
              <div className="fy-ring three" />
              <span className="fy-sphere a" />
              <span className="fy-sphere b" />
              <span className="fy-sphere c" />
              <div className="fy-shadow" />
              <img
                fetchPriority="high"
                src="/brand/yar.webp"
                width="510"
                height="510"
                alt="ربات فروش‌یار روی بستهٔ سفارش"
              />
              <div className="fy-float insta">
                <PlatformIcon platform="INSTAGRAM" size={38} />
                <div>
                  <b>پیام جدید</b>
                  <span>این مدل موجوده؟</span>
                </div>
              </div>
              <div className="fy-float order">
                <em>
                  <IconCheckCircle size={25} />
                </em>
                <div>
                  <b>سفارش ثبت شد</b>
                  <span>۸۹۰٬۰۰۰ تومان</span>
                </div>
              </div>
              <div className="fy-telegram">
                <PlatformIcon platform="TELEGRAM" size={50} />
              </div>
            </div>
          </section>
          <section className="fy-wrap fy-channels" aria-label="کانال‌های فروش">
            <span>یک دستیار برای همهٔ کانال‌های شما</span>
            {(
              [
                ['INSTAGRAM', 'اینستاگرام'],
                ['TELEGRAM', 'تلگرام'],
                ['BALE', 'بله'],
                ['RUBIKA', 'روبیکا'],
              ] as const
            ).map(([id, title]) => (
              <div key={id}>
                <PlatformIcon platform={id} size={34} />
                {title}
              </div>
            ))}
          </section>
        </div>
        <section id="features" className="fy-wrap fy-demo">
          <div>
            <span className="fy-tag">دموی تعاملی</span>
            <h2>
              مشتری چه می‌پرسد؟
              <br />
              فروش‌یار چه می‌گوید؟
            </h2>
            <p>یک موضوع را انتخاب کنید تا پاسخ دستیار یک فروشگاه نمونه را ببینید.</p>
            <div className="fy-options">
              {examples.map(([name], i) => (
                <button
                  type="button"
                  className="btn btn-outline"
                  key={name}
                  aria-pressed={i === topic}
                  onClick={() => setTopic(i)}
                >
                  {name}
                </button>
              ))}
            </div>
          </div>
          <div className="fy-chat">
            <header>
              <BrandLogo /> <b>بوتیک باران</b>
              <small>گفت‌وگوی نمونه</small>
            </header>
            <div key={label} aria-live="polite">
              <p>{question}</p>
              <p>{answer}</p>
              <small>
                <IconCheckCircle size={16} /> {source}
              </small>
            </div>
          </div>
        </section>
        <section className="fy-wrap fy-how" id="how">
          <h2>چطور شروع کنم؟</h2>
          <div>
            {flow.map(([Icon, title, desc]) => (
              <article key={title}>
                <Icon size={28} />
                <h3>{title}</h3>
                <p>{desc}</p>
              </article>
            ))}
          </div>
        </section>
        <LandingPlans />
        <section className="fy-wrap fy-faq" id="faq">
          <h2>سوالات متداول</h2>
          {faqs.map((f) => (
            <details key={f.q}>
              <summary>
                {f.q}
                <IconPlus size={19} />
              </summary>
              <p>{f.a}</p>
            </details>
          ))}
        </section>
      </main>
      <footer>
        <div className="fy-wrap">
          {brand}
          <Link href="/app">پنل فروشنده</Link>
          <Link href="/support">پشتیبانی</Link>
          <Link href="/privacy">حریم خصوصی</Link>
          <Link href="/terms">شرایط استفاده</Link>
          <Link className="btn btn-primary" href={start}>
            {token ? 'داشبورد' : 'شروع رایگان'}
          </Link>
        </div>
      </footer>
    </div>
  );
}
