'use client';
import { useState, useRef, useEffect } from 'react';
import {
  Menu,
  X,
  LogIn,
  ArrowLeft,
  ShoppingBag,
  Store,
  ChevronDown,
  Headset,
  MessageSquareText,
  Send,
  Ticket,
  Plus,
} from '@/components/glyphs';
import Link from '@/components/navigation-link';
import { BrandLogo } from '@/components/brand-logo';
import { useAuth } from '@/lib/auth';
import { HeroSphere } from '@/components/hero-sphere';
import { Foil, WaveGrid } from '@/components/landing-effects';
import { AmbientBackground } from '@/components/ambient-background';
import { OrderStory, useOrderStory } from '@/components/order-story';
import { SupportContactLinks, useSupportContacts } from '@/components/support-contacts';
import { LandingPlans } from '@/components/landing-plans';
import { faqs, faqJsonLd } from '@/lib/faq';
import './home.css';

const channels = [
  ['instagram.svg', 'اینستاگرام'],
  ['telegram.svg', 'تلگرام'],
  ['bale.jpg', 'بله'],
  ['rubika.png', 'روبیکا'],
];
const examples = [
  ['قیمت و موجودی', 'کیف مشکی دارید؟', 'بله، ۳ تا داریم. قیمتش ۸۹۰٬۰۰۰ تومنه.'],
  [
    'ارسال',
    'به شیراز هم ارسال دارید؟',
    'بله، با پست پیشتاز می‌فرستیم. ۲ تا ۴ روز کاری طول می‌کشه.',
  ],
  [
    'ارجاع به فروشنده',
    'می‌تونم با فروشنده صحبت کنم؟',
    'در فروشگاه متصل، پیام شما برای فروشنده می‌ره و همین‌جا پاسخ می‌گیرید.',
  ],
];
const steps = [
  { number: '۱', title: 'محصولات را اضافه کنید', detail: 'دستی یا با فایل اکسل', Icon: ShoppingBag },
  {
    number: '۲',
    title: 'پاسخ‌ها را امتحان کنید',
    detail: 'با قیمت و موجودی فروشگاه خودتان',
    Icon: MessageSquareText,
  },
  { number: '۳', title: 'پیام‌رسان را وصل کنید', detail: 'گفت‌وگوها را از پنل دنبال کنید', Icon: Send },
];
function Logo() {
  return (
    <a className="home-brand" href="#top" aria-label="سلورا، ابتدای صفحه">
      <BrandLogo size={44} />
      سلورا
    </a>
  );
}
function Header({ signedIn }: { signedIn: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let anchor = window.scrollY;
    function scroll() {
      const current = Math.max(0, window.scrollY);
      if (current > 32 && Math.abs(current - anchor) < 14) return;
      const collapse = !reduced.matches && current > 64 && current > anchor;
      anchor = current;
      if (collapse && ref.current?.querySelector('nav :focus-visible')) return;
      setCompact(collapse);
      if (collapse || current < 20) setOpen(false);
    }
    function motion() {
      anchor = window.scrollY;
      if (reduced.matches) setCompact(false);
    }
    window.addEventListener('scroll', scroll, { passive: true });
    reduced.addEventListener('change', motion);
    return () => {
      window.removeEventListener('scroll', scroll);
      reduced.removeEventListener('change', motion);
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    function outside(e: PointerEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    }
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [open]);
  return (
    <header className="home-wrap home-nav" data-compact={compact} data-open={open}
      ref={ref}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          setOpen(false);
          ref.current?.querySelector('button')?.focus();
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onClick={(e) => {
        if ((e.target as Element).closest('a')) setOpen(false);
      }}
    >
      <button
        aria-label={open ? 'بستن منو' : 'منو'}
        aria-expanded={open}
        className="menu"
        aria-controls="navigation"
        onClick={() => setOpen(!open)}
      >
        {open ? <X /> : <Menu />}
      </button>
      <Logo />
      <nav className="line" id="navigation" aria-label="ناوبری اصلی">
        <a href="#features">آزمایش دستیار</a>
        <a href="#how">راه‌اندازی</a>
        <a href="#plans">تعرفه‌ها</a>
        <a href="#faq">پرسش‌های متداول</a>
        <Link href="/support">پشتیبانی</Link>
      </nav>
      <Link className="enter" aria-label={signedIn ? 'پنل فروشگاه' : 'ورود به حساب'} href={signedIn ? '/app' : '/login'}>
        <LogIn />
        {signedIn ? 'پنل فروشگاه' : 'ورود به حساب'}
      </Link>
    </header>
  );
}
function sampleReply(question: string) {
  const text = question.replace(/ي/g, 'ی').replace(/ك/g, 'ک');
  if (/فروشنده|اپراتور|پشتیبان|انسان/.test(text)) return examples[2][2];
  if (/ارسال|پست|تحویل|میرسه|می‌رسه|میاد/.test(text)) return examples[1][2];
  if (/کیف|سایز|قیمت|چند|موجود|رنگ/.test(text))
    return 'در این نمونه فقط کیف مشکی داریم. ۳ عدد موجوده و قیمت هر کدوم ۸۹۰٬۰۰۰ تومنه.';
  return 'می‌تونم دربارهٔ کیف مشکی، قیمت، موجودی یا روش ارسالش راهنمایی‌تون کنم.';
}
function Demo() {
  const [draft, setDraft] = useState('');
  const [ask, setAsk] = useState(examples[0][1]);
  const topic = examples.findIndex(([, question]) => question === ask);
  const reply = topic < 0 ? sampleReply(ask) : examples[topic][2];
  return (
    <section className="demo" id="features">
      <div>
        <h2>سلورا چطور جواب می‌دهد؟</h2>
        <p>دربارهٔ کیف مشکی سؤال کنید یا یکی از پیام‌های آماده را بفرستید. این شبیه‌ساز فقط در مرورگر شما اجرا می‌شود.</p>
        <div className="chips" role="group" aria-label="موضوع گفت‌وگو">
          {examples.map(([label], i) => (
            <button
              key={label}
              aria-controls="demo-conversation"
              aria-pressed={i === topic}
              onClick={() => setAsk(examples[i][1])}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="home-chat" id="demo-conversation">
        <div className="userbar">
          <div className="home-avatar">
            <Store />
          </div>
          بوتیک باران<small>گفت‌وگوی نمونه</small>
        </div>
        <div aria-live="polite" aria-atomic="true">
          <div className="ask" dir="auto">{ask}</div>
          <div className="answer" key={ask}>{reply}</div>
        </div>
        <form className="demo-input" onSubmit={(event) => {
          event.preventDefault();
          if (!draft.trim()) return;
          setAsk(draft.trim());
          setDraft('');
        }}>
          <input name="question" aria-label="سؤال از فروشگاه نمونه" placeholder="مثلاً کیف چند تومنه؟"
            autoComplete="off" maxLength={180} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <button type="submit" disabled={!draft.trim()} aria-label="ارسال سؤال نمونه"><Send aria-hidden /></button>
        </form>
      </div>
    </section>
  );
}
function Questions() {
  const [active, setActive] = useState(-1);
  return (
    <section className="faqbox" id="faq">
      <div className="pricehead">
        <h2>پرسش‌های متداول</h2>
      </div>
      {faqs.map(({ q, a }, i) => (
        <div className="qa" key={q}>
          <button
            aria-expanded={i === active}
            aria-controls={'faq-' + i}
            onClick={() => setActive(active === i ? -1 : i)}
          >
            {q}
            <Plus />
          </button>
          <div className="reply" id={'faq-' + i} inert={active !== i}>
            <div>
              <p>{a}</p>
            </div>
          </div>
        </div>
      ))}
    </section>
  );
}
function Footer() {
  const { contacts } = useSupportContacts();
  return (
    <footer className="home-footer">
      <WaveGrid />
      <div className="home-wrap">
        <div className="contact-grid">
          <div className="identity">
            <Logo />
            <a className="to-top" href="#top">
              <ChevronDown />
              بازگشت به بالا
            </a>
          </div>
          <div className="contact-block">
            <h3>ارتباط با ما</h3>
            <SupportContactLinks contacts={contacts} compact />
            <Link href="/support?contact=1">
              <Headset />
              تماس با ما
            </Link>
          </div>
          <div className="contact-block">
            <h3>پشتیبانی</h3>
            <Link href="/support">
              <MessageSquareText />
              گفت‌وگو با پشتیبانی
            </Link>
            <Link href="/app/ticket">
              <Ticket />
              پیگیری تیکت‌ها
            </Link>
          </div>
        </div>
        <div className="fineprint">
          <small>© سلورا</small>
          <div className="about">
            <Link href="/terms">شرایط استفاده</Link>
            <Link href="/privacy">حریم خصوصی</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
export default function Home() {
  const { token } = useAuth();
  const container = useRef<HTMLElement>(null);
  useOrderStory(container);
  return (
    <div className="sellora-home">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd()) }} />
      <main id="top" ref={container}>
        <a className="skip-story" href="#features">رد کردن نمایش سفارش</a>
        <Header signedIn={!!token} />
        <div className="story">
          <div className="pin">
            <HeroSphere />
            <section className="hero" aria-labelledby="headline">
              <div className="copy">
                <h1 id="headline">از اولین پیام تا ثبت سفارش</h1>
                <p>سلورا، دستیار هوشمند فروش شما، با قیمت و موجودی فروشگاهتان به مشتری پاسخ می‌دهد و در همان گفت‌وگو سفارش می‌گیرد.</p>
                <div className="cta">
                  <Link className="go" href={token ? '/app' : '/login?mode=register'}>
                    <Foil />
                    {token ? 'رفتن به پنل' : 'شروع رایگان'}
                    <ArrowLeft aria-hidden />
                  </Link>
                </div>
                <div className="hero-details">
                  {!token && <span>۶ روز رایگان، بدون نیاز به کارت بانکی</span>}
                  <div className="channels" role="group" aria-label="پیام‌رسان‌ها">
                    {channels.map(([file, name]) => (
                      <img key={file} src={`/icons/${file}`} alt={name} title={name} width="26" height="26" />
                    ))}
                  </div>
                </div>
              </div>
              <OrderStory />
            </section>
          </div>
        </div>
        <div className="home-wrap home-sections">
          <AmbientBackground />
          <Demo />
          <section id="how" aria-labelledby="setup-title">
            <div className="setup-intro">
              <h2 id="setup-title">راه‌اندازی در سه گام</h2>
            </div>
            <div className="how">
              <div className="rail" aria-hidden="true">
                <div id="fill" />
              </div>
              {steps.map(({ number, title, detail, Icon }) => (
                <div className="col" key={number}>
                  <i>{number}</i>
                  <div>
                    <b>{title}</b>
                    <small>{detail}</small>
                  </div>
                  <Icon />
                </div>
              ))}
            </div>
          </section>
          <LandingPlans />
          <Questions />
        </div>
      </main>
      <Footer />
    </div>
  );
}
