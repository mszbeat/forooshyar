'use client';

import { useEffect, useRef } from 'react';
import { observeScrollActivity } from '@/lib/scroll-activity';

// Limit the moving layers to their own section. The base gradient also works without JS.
export function AmbientBackground({ lamp = false }: { lamp?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const emitter = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const layer = ref.current!;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const sparks = emitter.current;
    const particles = sparks?.querySelectorAll('span');
    const animations: Animation[] = [];
    let pulse: Animation | undefined;
    let nextTypingSpark = 0;
    function cancelBurst() {
      pulse?.cancel();
      pulse = undefined;
      cancelParticles();
    }
    function cancelParticles() {
      animations.forEach(animation => animation.cancel());
      animations.length = 0;
    }
    let visible = false;
    function sync() {
      const active = visible && !document.hidden && !reduced.matches && 'WebGL2RenderingContext' in window;
      layer.dataset.active = String(active);
      if (!active) cancelBurst();
    }
    function brighten(event: MouseEvent) {
      if (!sparks || layer.dataset.active !== 'true') return;
      const bar = sparks.getBoundingClientRect();
      const origin = event.detail ? Math.min(.95, Math.max(.05, (event.clientX - bar.left) / bar.width)) : .5;
      cancelBurst();
      pulse = layer.animate([{ opacity: 1 }, { opacity: 1 / 1.3 }], {
        duration: 1000, easing: 'cubic-bezier(.15,.55,.3,1)',
      });
      scatter(origin * bar.width, false);
    }
    function typing(event: Event) {
      if (!sparks || layer.dataset.active !== 'true' || performance.now() < nextTypingSpark) return;
      const field = event.target;
      const editable = field instanceof HTMLTextAreaElement ||
        (field instanceof HTMLElement && field.isContentEditable) ||
        (field instanceof HTMLInputElement && /^(text|search|email|tel|url|password|number)$/.test(field.type));
      if (!editable) return;
      // Only real edits trigger the effect. No polling, text inspection or queued bursts.
      nextTypingSpark = performance.now() + 450 + Math.random() * 750;
      cancelParticles();
      scatter(sparks.clientWidth * (.06 + Math.random() * .88), true);
    }
    function scatter(origin: number, small: boolean) {
      const count = small ? 5 + Math.floor(Math.random() * 4) : particles?.length ?? 0;
      // Reuse a bounded set of particles. Each falls away from the bar on a short arc.
      particles?.forEach((particle, i) => {
        if (i >= count) return;
        const dx = (Math.random() - .5) * (small ? 94 : 148);
        const dy = 20 + Math.random() * (small ? 34 : 62);
        const start = origin + (Math.random() - .5) * 20;
        const tilt = Math.atan2(-dx, dy);
        const frames = [0, .18, .45, .72, 1].map(t => ({
          offset: t,
          opacity: t < .45 ? 1 : (1 - t) / .55,
          transform: `translate3d(${start + dx*t}px,${dy*t + 39*t*t - 4}px,0) rotate(${tilt*(1-t*.55)}rad) scale(${1-t*.6})`,
        }));
        const duration = small ? 250 + Math.random() * 135 : 330 + Math.random() * 310;
        animations.push(particle.animate(frames, { duration, delay: (i % 4) * 19 }));
      });
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    const haze = layer.querySelector('i')!;
    const unsubscribe = observeScrollActivity(scrolling => {
      haze.style.animationPlayState = scrolling ? 'paused' : '';
    });
    observer.observe(layer);
    document.addEventListener('visibilitychange', sync);
    reduced.addEventListener('change', sync);
    // Capture before controls stop propagation. Portalled dialogs belong to the same panel.
    if (lamp) {
      document.addEventListener('click', brighten, { capture: true, passive: true });
      document.addEventListener('input', typing, { capture: true, passive: true });
    }
    return () => {
      unsubscribe();
      observer.disconnect();
      cancelBurst();
      document.removeEventListener('click', brighten, true);
      document.removeEventListener('input', typing, true);
      document.removeEventListener('visibilitychange', sync);
      reduced.removeEventListener('change', sync);
    };
  }, [lamp]);
  if (!lamp) return <div ref={ref} aria-hidden="true" className="ambient-wash"><i /></div>;
  return (
    <>
      <div className="lamp-anchor" aria-hidden="true">
        <div ref={ref} className="panel-lamp"><i /></div>
      </div>
      <div ref={emitter} className="lamp-sparks" aria-hidden="true">
        {Array.from({ length: 14 }, (_, i) => <span key={i} />)}
      </div>
    </>
  );
}
