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
} from 'lucide-react';
import Link from '@/components/navigation-link';
import { BrandLogo } from '@/components/brand-logo';
import { useAuth } from '@/lib/auth';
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
  ['قیمت و موجودی', 'هودی یاسی سایز مدیوم دارید؟', 'بله، ۳ تا داریم. قیمتش ۸۹۰٬۰۰۰ تومنه.'],
  [
    'ارسال',
    'به شیراز هم ارسال دارید؟',
    'بله، با پست پیشتاز می‌فرستیم. ۲ تا ۴ روز کاری طول می‌کشه.',
    'بله، با پیشتاز در ۲ تا ۴ روز کاری.',
  ],
  [
    'ارجاع به فروشنده',
    'می‌تونم با فروشنده صحبت کنم؟',
    'پیامتون رو برای فروشنده فرستادم. همین‌جا بهتون پاسخ می‌ده.',
    'پیامتون رو به فروشنده رسوندم.',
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
  useEffect(() => {
    if (!open) return;
    function outside(e: PointerEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    }
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [open]);
  return (
    <header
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
        <a href="#features">نمونهٔ پاسخ</a>
        <a href="#plans">تعرفه‌ها</a>
        <a href="#faq">پرسش‌های متداول</a>
        <Link href="/support">پشتیبانی</Link>
      </nav>
      <Link className="enter" href={signedIn ? '/app' : '/login'}>
        <LogIn />
        {signedIn ? 'پنل فروشگاه' : 'ورود به حساب'}
      </Link>
    </header>
  );
}
function Demo() {
  const [topic, setTopic] = useState(0);
  const [, ask, reply, short] = examples[topic];
  return (
    <section className="demo" id="features">
      <div>
        <h2>سلورا چطور جواب می‌دهد؟</h2>
        <p>یک موضوع را برای دیدن پاسخ نمونه انتخاب کنید.</p>
        <div className="chips" role="group" aria-label="موضوع گفت‌وگو">
          {examples.map(([label], i) => (
            <button
              key={label}
              aria-controls="demo-conversation"
              aria-pressed={i === topic}
              onClick={() => setTopic(i)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="home-chat" id="demo-conversation" aria-live="polite" aria-atomic="true">
        <div className="userbar">
          <div className="home-avatar">
            <Store />
          </div>
          بوتیک باران<small>گفت‌وگوی نمونه</small>
        </div>
        <div className="ask">{ask}</div>
        <div className="answer" key={topic}>
          <span className="wide-answer">{reply}</span>
          <span className="mobile-answer">{short || reply}</span>
        </div>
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
      <main className="home-wrap" id="top" ref={container}>
        <div className="story">
          <div className="pin">
            <Header signedIn={!!token} />
            <section className="hero">
              <div className="copy">
                <div className="tag">
                  <ShoppingBag />
                  دستیار فروش در پیام‌رسان‌ها
                </div>
                <h1>
                  پاسخ به مشتری،
                  <br />
                  <span className="tone">ثبت سفارش در چت</span>
                </h1>
                <p>
                  سلورا قیمت و موجودی را از فروشگاهتان می‌خواند، به مشتری جواب می‌دهد و همان‌جا سفارش می‌گیرد.
                </p>
                <div className="cta">
                  <Link className="go" href={token ? '/app' : '/login?mode=register'}>
                    {token ? 'رفتن به پنل' : 'ساخت فروشگاه رایگان'}
                    <ArrowLeft />
                  </Link>
                  {!token && (
                    <div className="terms">
                      <b>۶ روز استفادهٔ رایگان</b>
                      <br />
                      بدون نیاز به کارت بانکی
                    </div>
                  )}
                </div>
                <div className="channels">
                  {channels.map(([file, name]) => (
                    <span key={file}>
                      <img alt="" width="23" height="23" src={'/icons/' + file} />
                      {name}
                    </span>
                  ))}
                </div>
              </div>
              <OrderStory />
            </section>
            <a href="#features" className="advance" aria-label="رفتن به نمونهٔ پاسخ">
              <span>ادامه با اسکرول</span>
              <ChevronDown />
            </a>
          </div>
        </div>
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
      </main>
      <Footer />
    </div>
  );
}
