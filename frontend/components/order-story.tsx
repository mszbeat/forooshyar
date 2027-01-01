'use client';
import Image from 'next/image';
import { Check } from '@/components/glyphs';
import { useEffect, useState, type RefObject } from 'react';

export function OrderStory() {
  return (
    <div
      className="art"
      role="img"
      aria-label="مشتری می‌پرسد کیف مشکی دارید؟ سلورا می‌گوید بله، داریم. مشتری می‌گوید می‌خوامش و سفارش ثبت می‌شود."
    >
      <Image
        className="robot"
        alt=""
        width={1254}
        height={1254}
        sizes="(max-width: 699px) 61vw, (max-width: 1324px) 29vw, 385px"
        priority
        src="/brand/yar.webp"
      />
      <svg className="flight" aria-hidden="true" viewBox="0 0 600 530">
        <defs>
          <path
            id="route"
            d="M479 106 C438 32 353 1 262 11 C156 24 74 85 99 118 C120 145 146 99 109 95 C62 90 -7 195 0 294 C7 390 78 456 129 449 C171 443 146 398 120 423 C97 445 159 484 204 488"
          />
        </defs>
        <use className="dots" href="#route" opacity=".46" />
      </svg>
      <canvas id="trail" aria-hidden="true" width="600" height="530" />
      <svg id="plane" aria-hidden="true" viewBox="-30 -30 60 60">
        <path d="M26 0L-17 -17L-11 0L-17 17Z" stroke="var(--bg)" strokeWidth="6" fill="var(--bg)" />
        <path d="M26 0L-17 -17L-11 0L-17 17Z" fill="var(--key)" stroke="var(--key)" strokeWidth="2" />
        <path d="M-11 0L16 0L-15 12Z" stroke="none" fill="var(--soft)" />
      </svg>
      <div className="home-bubble incoming on">
        <img alt="" src="/icons/instagram.svg" />
        <div>
          <small>مشتری</small>کیف مشکی دارید؟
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
          <small>کیف مشکی · ۱ عدد</small>
        </div>
      </div>
    </div>
  );
}

// Native sticky scrolling leaves wheel, keyboard and touch input to the browser.
export function useOrderStory(container: RefObject<HTMLElement | null>) {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const root = container.current!;
    const find = (s: string) => root.querySelector<HTMLElement>(s)!;
    const nav = find('.home-nav');
    const story = find('.story'),
      pin = find('.pin'),
      art = find('.art');
    const route = root.querySelector<SVGPathElement>('#route')!;
    const plane = find('#plane');
    const trail = root.querySelector<HTMLCanvasElement>('#trail')!;
    const ink = trail.getContext('2d');
    const arrivals = root.querySelectorAll<HTMLElement>('[data-at]');
    const rail = find('.rail'),
      fill = find('#fill'),
      steps = root.querySelectorAll<HTMLElement>('.how .col');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const clamp = (n: number) => Math.max(0, Math.min(n, 1));
    // Sample once, outside the per-frame path. Each checkpoint is tied to a bubble.
    const length = route.getTotalLength(),
      samples = 192;
    const path = Array.from({ length: samples + 1 }, (_, i) =>
      route.getPointAtLength((length * i) / samples),
    );
    // Changing an SVG mask's dash array forces layout on each scroll tick.
    // Paint only crossed dots, using the same spacing as the faint SVG guide.
    const spacing = 10.8;
    const dots = Array.from({ length: Math.ceil(length / spacing) }, (_, i) =>
      route.getPointAtLength(i * spacing + .9),
    );
    let painted = 0;
    function paint(to: number) {
      if (!ink || painted === to) return;
      if (painted > to) {
        ink.clearRect(0, 0, 600, 530);
        painted = 0;
      }
      ink.beginPath();
      while (painted < to) {
        const { x, y } = dots[painted++];
        ink.moveTo(x + 2.6, y);
        ink.arc(x, y, 2.6, 0, Math.PI * 2);
      }
      ink.fill();
    }
    function tint() {
      if (!ink) return;
      ink.setTransform(trail.width / 600, 0, 0, trail.height / 530, 0, 0);
      ink.fillStyle = getComputedStyle(trail).color;
      const count = painted;
      paint(0);
      paint(count);
    }
    function sizeTrail() {
      // Match the visible route instead of uploading a desktop-size bitmap on a phone.
      const width = Math.max(1, Math.min(900, Math.ceil(art.clientWidth * devicePixelRatio)));
      if (width === trail.width) return;
      trail.width = width;
      trail.height = Math.round(width * 530 / 600);
      tint();
    }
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
      anchor = 0,
      hold = 0,
      previous = -1,
      lastRail = -1,
      railTop = 0,
      span = 1,
      aim = 0;
    let collapsed = false;
    let disposed = false,
      measured = false;
    // The pinned interval includes the short hold on the order confirmation.
    // Once it ends, ignore small changes of direction from touchpads.
    function updateHeader(y: number) {
      const pinned = reduce.matches || y <= run + hold;
      if (!pinned && Math.abs(y - anchor) < 14) return;
      const next = !pinned && y > anchor;
      anchor = y;
      if (next === collapsed || (next && nav.querySelector('nav :focus-visible'))) return;
      collapsed = next;
      setCompact(next);
    }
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
      // Move the small icon independently of the SVG path. Its box is 60 route units.
      plane.style.transform = `translate3d(${(x / 60 - .5) * 100}%,${(y / 60 - .5) * 100}%,0) rotate(${angle}deg) scale(${1 - .64 * landing})`;
      plane.style.opacity = String(1 - landing * landing);
      paint(Math.round(dots.length * ratio));
      arrivals.forEach((b) => {
        const at = Number(b.dataset.at);
        if (previous < 0 || (previous >= at) !== (t >= at)) b.classList.toggle('on', t >= at);
      });
      if (previous < 0 || (previous >= 1) !== (t >= 1)) art.classList.toggle('complete', t >= 1);
    }
    function draw() {
      frame = 0;
      const y = Math.max(0, scrollY);
      const t = run ? clamp(y / run) : 1;
      if (previous !== t) {
        fly(t);
        previous = t;
      }
      updateHeader(y);
      const r = run ? clamp((y + aim - railTop) / span) : 1;
      if (lastRail !== r) {
        fill.style.transform = 'scaleY(' + r + ')';
        steps.forEach((step, i) => step.classList.toggle('lit', r >= i / (steps.length - 1)));
        lastRail = r;
      }
    }
    function layout() {
      layoutFrame = 0;
      const oldRun = run + hold,
        y = scrollY;
      sizeTrail();
      const view = innerHeight;
      run = reduce.matches ? 0 : Math.max(660, Math.min(1040, Math.round(view * 1.12)));
      hold = Math.round(run * 0.09);
      story.style.setProperty('--run', run + hold + 'px');
      if (measured && y > 0 && oldRun !== run + hold) {
        if (y >= oldRun) scrollTo({ top: y + run + hold - oldRun, behavior: 'instant' });
        else if (oldRun)
          scrollTo({ top: (y * (run + hold)) / oldRun, behavior: 'instant' });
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
    const palette = new MutationObserver(tint);
    palette.observe(document.documentElement, { attributes: true, attributeFilter: ['style','data-theme'] });
    tint();
    const watcher = new ResizeObserver(measure);
    [pin, find('.how'), find('#features')].forEach((el) => watcher.observe(el));
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', measure);
    reduce.addEventListener('change', measure);
    layout();
    return () => {
      disposed = true;
      palette.disconnect();
      watcher.disconnect();
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', measure);
      reduce.removeEventListener('change', measure);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(layoutFrame);
    };
  }, [container]);
  return compact;
}
