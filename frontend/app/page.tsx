'use client';
import Link from '@/components/navigation-link';
import { useState } from 'react';
import { TopicPicker } from '@/components/topic-picker';
import {
  IconChat,
  IconCheck,
  IconBox,
  IconStore,
  IconPlus,
  IconCheckCircle,
  IconBolt,
} from '@/components/icons';
import { Crown } from 'lucide-react';
import { BrandLogo } from '@/components/brand-logo';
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
export default function Home() {
  const [topic, setTopic] = useState(0);
  const { token } = useAuth();
  const start = token ? '/app' : '/login?mode=register';
  const [label, question, answer, source] = examples[topic];
  return (
    <div className="land fy">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd()) }} />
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
                سلورا پیام‌های مشتریان را به‌جای شما جواب می‌دهد، قیمت و موجودی را از فروشگاه شما می‌خواند و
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
              <svg className="order-path" aria-hidden="true" viewBox="0 0 100 100" fill="none">
                <circle cx="50" cy="50" r="48" pathLength="100" stroke="url(#order-trail)"
                  strokeDasharray="8 92" strokeLinecap="round" strokeWidth=".42" />
                <circle cx="98" cy="50" r=".65" fill="currentColor" />
                <defs>
                  <linearGradient id="order-trail" gradientUnits="userSpaceOnUse" x1="98" y1="50" x2="98" y2="73">
                    <stop stopColor="currentColor" />
                    <stop offset="1" stopColor="currentColor" stopOpacity="0" />
                  </linearGradient>
                </defs>
              </svg>
              <img
                decoding="async"
                fetchPriority="high"
                src="/brand/yar.webp"
                width="510"
                height="510"
                alt="دستیار هوشمند سلورا"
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
        <section className="fy-wrap sellora-upgrade" aria-label="اشتراک سلورا">
          <span className="upgrade-emblem"><Crown size={24}/></span>
          <div className="upgrade-copy"><strong>اشتراک سلورا</strong><span>امکانات بیشتر، مدیریت حرفه‌ای‌تر فروشگاه و گفت‌وگوهای بیشتر با مشتریان</span></div>
          <a className="upgrade-action" href="#plans">مشاهدهٔ پلن‌ها</a>
        </section>
        <section id="features" className="fy-wrap fy-demo">
          <div>
            <span className="fy-tag">دموی تعاملی</span>
            <h2>
              مشتری چه می‌پرسد؟
              <br />
              سلورا چه می‌گوید؟
            </h2>
            <p>یک موضوع را انتخاب کنید تا پاسخ دستیار یک فروشگاه نمونه را ببینید.</p>
            <TopicPicker labels={examples.map(row=>row[0])} selected={topic} onSelect={setTopic}/>
          </div>
          <div className="fy-chat" id="demo-conversation" aria-live="polite" aria-atomic="true">
            <header>
              <BrandLogo /> <b>بوتیک باران</b>
              <small>گفت‌وگوی نمونه</small>
            </header>
            <div key={label}>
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
          <h2>سؤالات متداول</h2>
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

    </div>
  );
}
