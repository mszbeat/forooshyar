'use client';
import { Check } from 'lucide-react';
import { useEffect, type RefObject } from 'react';

export function OrderStory() {
  return (
    <div
      className="art"
      role="img"
      aria-label="مشتری می‌پرسد هودی یاسی دارید؟ سلورا می‌گوید بله، داریم. مشتری می‌گوید می‌خوامش و سفارش ثبت می‌شود."
    >
      <svg className="shape" viewBox="0 0 580 514" aria-hidden="true">
        <path
          fill="var(--paint)"
          d="M66 239C71 108 176 69 294 66L383 64C480 63 526 123 520 230L515 311C507 424 444 456 346 465L310 468L231 507Q211 516 215 493L221 473C134 473 57 437 62 336Z"
        />
        <path
          stroke="var(--pen)"
          opacity=".8"
          strokeWidth="1.5"
          d="M46 270C40 186 85 115 207 90L350 57C461 30 532 110 537 206L542 283C549 395 477 432 387 449L306 465L243 503"
        />
      </svg>
      <img className="robot" alt="" width="1254" height="1254" fetchPriority="high" src="/brand/yar.webp" />
      <svg className="flight" aria-hidden="true" viewBox="0 0 600 530">
        <defs>
          <path
            id="route"
            d="M479 106 C438 32 353 1 262 11 C156 24 74 85 99 118 C120 145 146 99 109 95 C62 90 -7 195 0 294 C7 390 78 456 129 449 C171 443 146 398 120 423 C97 445 159 484 204 488"
          />
          <mask id="travelled" maskUnits="userSpaceOnUse" x="-20" y="-20" width="650" height="580">
            <use
              href="#route"
              id="trail"
              fill="none"
              stroke="white"
              strokeWidth="10"
              strokeDasharray="0 2000"
            />
          </mask>
        </defs>
        <use className="dots" href="#route" opacity=".46" />
        <use className="dots passed" href="#route" mask="url(#travelled)" />
        <g id="plane" transform="translate(479 106) rotate(-120)">
          <path d="M26 0L-17 -17L-11 0L-17 17Z" stroke="var(--bg)" strokeWidth="6" fill="var(--bg)" />
          <path d="M26 0L-17 -17L-11 0L-17 17Z" fill="var(--key)" stroke="var(--key)" strokeWidth="2" />
          <path d="M-11 0L16 0L-15 12Z" stroke="none" fill="var(--paint)" />
        </g>
      </svg>
      <div className="home-bubble incoming on">
        <img alt="" src="/icons/instagram.svg" />
        <div>
          <small>مشتری</small>هودی یاسی دارید؟
        </div>
      </div>
      <div className="home-bubble bot-says" data-at="0.25">
        <div>بله، داریم.</div>
      </div>
      <div className="home-bubble want" data-at="0.5">
        <img alt="" src="/icons/instagram.svg" />
        <div>
          <small>مشتری</small>می‌خوامش
        </div>
      </div>
      <div className="home-bubble sale" data-at="0.85">
        <div className="tick">
          <Check />
        </div>
        <div>
          <span className="waiting">ثبت سفارش</span>
          <span className="done">سفارش ثبت شد</span>
          <small>هودی یاسی · ۱ عدد</small>
        </div>
      </div>
    </div>
  );
}

// Native sticky scrolling leaves wheel, keyboard and touch input to the browser.
export function useOrderStory(container: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = container.current!;
    const find = (s: string) => root.querySelector<HTMLElement>(s)!;
    const story = find('.story'),
      pin = find('.pin'),
      art = find('.art');
    const route = root.querySelector<SVGPathElement>('#route')!;
    const plane = find('#plane'),
      trail = find('#trail');
    const arrivals = root.querySelectorAll<HTMLElement>('[data-at]');
    const rail = find('.rail'),
      fill = find('#fill'),
      steps = root.querySelectorAll<HTMLElement>('.how .col');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const clamp = (n: number) => Math.max(0, Math.min(n, 1));
    // Sample once, outside the per-frame path. Each checkpoint is tied to a bubble.
    const length = route.getTotalLength(),
      samples = 512;
    const path = Array.from({ length: samples + 1 }, (_, i) =>
      route.getPointAtLength((length * i) / samples),
    );
    const nearest = (x: number, y: number) =>
      path.reduce(
        (best, p, i) =>
          Math.hypot(p.x - x, p.y - y) < Math.hypot(path[best].x - x, path[best].y - y) ? i : best,
        0,
      ) / samples;
    const checkpoints = [
      [0, 0],
      [0.25, nearest(262, 11)],
      [0.5, nearest(2, 247)],
      [1, 1],
    ];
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
    function fly(t: number) {
      const end = checkpoints.findIndex(([at], i) => i > 0 && at >= t);
      const [a, from] = checkpoints[end - 1],
        [b, to] = checkpoints[end];
      const ratio = from + ((to - from) * (t - a)) / (b - a);
      const u = ratio * samples,
        i = Math.min(samples - 1, Math.floor(u)),
        f = u - i;
      const p = path[i],
        q = path[i + 1],
        before = path[Math.max(0, i - 1)],
        after = path[Math.min(samples, i + 2)];
      const angle = (Math.atan2(after.y - before.y, after.x - before.x) * 180) / Math.PI;
      const landing = clamp((t - 0.945) / 0.055);
      const x = p.x + (q.x - p.x) * f,
        y = p.y + (q.y - p.y) * f;
      plane.setAttribute('transform', `translate(${x} ${y}) rotate(${angle}) scale(${1 - 0.64 * landing})`);
      plane.style.opacity = String(1 - landing * landing);
      trail.setAttribute('stroke-dasharray', length * ratio + ' ' + (length + 1));
      arrivals.forEach((b) => b.classList.toggle('on', t >= Number(b.dataset.at)));
      art.classList.toggle('complete', t >= 1);
    }
    function draw() {
      frame = 0;
      const t = run ? clamp((scrollY - start) / run) : 1;
      if (previous !== t) {
        fly(t);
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
}
