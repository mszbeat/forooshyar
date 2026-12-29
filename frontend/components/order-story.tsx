'use client';
import { ArrowLeft, CheckCheck, CircleCheck, RotateCcw, Send, Sparkles, Store } from 'lucide-react';
import { useEffect, useState, type RefObject } from 'react';

const channels = [
  { icon: 'instagram.svg', title: 'اینستاگرام', question: 'سلام، هودی یاسی سایز مدیوم دارید؟', reply: 'سلام، بله! ۳ تا داریم. قیمتش ۸۹۰٬۰۰۰ تومنه.' },
  { icon: 'telegram.svg', title: 'تلگرام', question: 'قیمت هودی یاسی چنده؟', reply: '۸۹۰٬۰۰۰ تومان. سایز مدیوم موجوده.' },
  { icon: 'bale.jpg', title: 'بله', question: 'هودی مدیوم چه رنگی دارید؟', reply: 'رنگ یاسی موجوده. قیمتش ۸۹۰٬۰۰۰ تومنه.' },
  { icon: 'rubika.png', title: 'روبیکا', question: 'هنوز از هودی یاسی مونده؟', reply: 'بله، ۳ عدد مدیوم داریم. هر کدوم ۸۹۰٬۰۰۰ تومان.' },
];
const checkpoints = [0, 0.25, 0.5, 0.85, 1];
const actions = ['مشاهدهٔ پاسخ', 'ادامهٔ گفت‌وگو', 'مشاهدهٔ سفارش', 'مشاهدهٔ نتیجه', 'نمایش دوباره'];

export function OrderStory({ stage, advance }: { stage: number; advance: () => void }) {
  const [selected, setSelected] = useState(0);
  const channel = channels[selected];
  return (
    <div className="art" role="group" aria-label="پیش‌نمایش سفارش در بوتیک باران">
      <div className="preview-bar">
        <Store aria-hidden /> بوتیک باران
        <span>پیش‌نمایش فروشگاه</span>
        <div className="window-lights" aria-hidden="true"><i /><i /><i /></div>
      </div>
      <div className="preview-body">
        <div className="preview-channels" role="group" aria-label="پیام‌رسان نمونه">
          {channels.map(({ icon, title }, i) => (
            <button type="button" key={icon} aria-pressed={i === selected} aria-label={title}
              aria-controls="sample-thread" onClick={() => setSelected(i)}>
              <img src={'/icons/' + icon} width="24" height="24" alt="" />
              <span>{title}</span>
            </button>
          ))}
        </div>
        <div className="preview-chat">
          <div className="preview-title"><Sparkles aria-hidden /> دستیار سلورا <small>آنلاین</small></div>
          <div id="sample-thread" aria-live="polite" aria-atomic="true">
            <div key={channel.icon} className="thread-messages">
              <div className="incoming">{channel.question}</div>
              {stage === 0 && <div className="lookup"><Sparkles aria-hidden /> بررسی قیمت و موجودی هودی یاسی</div>}
              {stage >= 1 && <div className="bot-says">{channel.reply}<CheckCheck aria-hidden /></div>}
              {stage >= 2 && <div className="want">عالیه، یه مدیوم می‌خوام.</div>}
              {stage >= 3 && (
                <div className="sale">
                  <CircleCheck aria-hidden />
                  {stage === 4 ? <span className="done">سفارش ثبت شد</span> : <span className="waiting">در حال ثبت سفارش…</span>}
                </div>
              )}
            </div>
          </div>
          <button type="button" className="next-message" onClick={advance}>
            {stage === 4 ? <RotateCcw aria-hidden /> : <ArrowLeft aria-hidden />}
            {actions[stage]}
          </button>
        </div>
        <div className="preview-product">
          <img alt="هودی یاسی" src="/brand/hoodie.webp" width="148" height="148" />
          <div>
            <b>هودی یاسی</b>
            <span>۸۹۰٬۰۰۰ تومان</span>
            <small>{stage === 4 ? '۲ عدد باقی‌مانده' : '۳ عدد موجود'}</small>
          </div>
        </div>
      </div>
      <div className="delivery-path" aria-hidden="true">
        <Send id="plane" style={{ opacity: stage === 4 ? 0 : 1 }} />
      </div>
    </div>
  );
}

// Native sticky scrolling leaves wheel, keyboard and touch input to the browser.
export function useOrderStory(container: RefObject<HTMLElement | null>) {
  const [stage, setStage] = useState(0);
  function advance() {
    const pin = container.current!.querySelector<HTMLElement>('.pin')!;
    const story = pin.parentElement!;
    const run = story.offsetHeight - pin.offsetHeight;
    const target = stage === 4 ? 0 : checkpoints[stage + 1] + 0.005;
    const top = story.getBoundingClientRect().top + scrollY + Math.max(0, pin.offsetHeight - innerHeight);
    window.scrollTo({ top: top + run * target / 1.09, behavior: 'smooth' });
  }
  useEffect(() => {
    const root = container.current!;
    const find = (s: string) => root.querySelector<HTMLElement>(s)!;
    const story = find('.story'),
      pin = find('.pin'),
      art = find('.art');
    const rail = find('.rail'),
      fill = find('#fill'),
      steps = root.querySelectorAll<HTMLElement>('.how .col');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const clamp = (n: number) => Math.max(0, Math.min(n, 1));
    let lastStage = -1;
    let frame = 0,
      layoutFrame = 0,
      run = 1,
      start = 0,
      hold = 0,
      previous = -1,
      lastRail = -1,
      railTop = 0,
      span = 1,
      aim = 0;
    let disposed = false,
      measured = false;
    function draw() {
      frame = 0;
      const t = run ? clamp((scrollY - start) / run) : 1;
      if (previous !== t) {
        art.style.setProperty('--progress', t * 100 + '%');
        const next = checkpoints.reduce((index, at, i) => t >= at ? i : index, 0);
        if (next !== lastStage) {
          lastStage = next;
          setStage(next);
        }
        previous = t;
      }
      const r = run ? clamp((scrollY + aim - railTop) / span) : 1;
      if (lastRail !== r) {
        fill.style.transform = 'scaleY(' + r + ')';
        steps.forEach((step, i) => step.classList.toggle('lit', r >= i / (steps.length - 1)));
        lastRail = r;
      }
    }
    function layout() {
      layoutFrame = 0;
      const oldRun = run + hold,
        oldStart = start,
        y = scrollY;
      const height = pin.offsetHeight,
        view = innerHeight;
      start = reduce.matches ? 0 : Math.max(0, height - view);
      run = reduce.matches ? 0 : Math.max(660, Math.min(1040, Math.round(view * 1.12)));
      hold = Math.round(run * 0.09);
      pin.style.top = -start + 'px';
      story.style.setProperty('--run', run + hold + 'px');
      if (measured && y > 0 && oldRun !== run + hold) {
        if (y >= oldStart + oldRun) scrollTo({ top: y + run + hold - oldRun, behavior: 'instant' });
        else if (y >= oldStart && oldRun)
          scrollTo({ top: start + ((y - oldStart) * (run + hold)) / oldRun, behavior: 'instant' });
      }
      measured = true;
      rail.style.height = steps[steps.length - 1].offsetTop - steps[0].offsetTop + 'px';
      const box = rail.getBoundingClientRect();
      railTop = box.top + scrollY;
      span = Math.max(1, box.height);
      aim = view * 0.6;
      previous = lastRail = -1;
      draw();
    }
    function queue() {
      if (!frame && !reduce.matches) frame = requestAnimationFrame(draw);
    }
    function measure() {
      if (!disposed && !layoutFrame) layoutFrame = requestAnimationFrame(layout);
    }
    const watcher = new ResizeObserver(measure);
    [pin, find('.how'), find('#features')].forEach((el) => watcher.observe(el));
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', measure);
    reduce.addEventListener('change', measure);
    layout();
    return () => {
      disposed = true;
      watcher.disconnect();
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', measure);
      reduce.removeEventListener('change', measure);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(layoutFrame);
    };
  }, [container]);
  return { stage, advance };
}
