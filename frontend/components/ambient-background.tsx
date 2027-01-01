'use client';

import { useEffect, useRef } from 'react';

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
    let cursor = 0;
    const handledKeys = new WeakSet<EventTarget>();
    function cancelBurst() {
      pulse?.cancel();
      pulse = undefined;
      cursor = 0;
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
    function releaseKey(event: Event) {
      if (event.target) handledKeys.delete(event.target);
    }
    function typing(event: Event) {
      const field = event.target;
      if (!sparks || !field || layer.dataset.active !== 'true') return;
      if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
        if (field.readOnly || field.disabled) return;
        if (field instanceof HTMLInputElement && !/^(text|search|email|tel|url|password|number)$/.test(field.type)) return;
      } else if (!(field instanceof HTMLElement && field.isContentEditable)) return;

      // Hardware keys may also fire input. Mobile keyboards and IMEs can send input alone.
      if (event instanceof KeyboardEvent) {
        handledKeys.delete(field);
        if (event.isComposing || event.key === 'Unidentified' || event.key === 'Process' ||
            event.ctrlKey || event.metaKey || event.altKey || event.key === 'Shift' || event.key === 'Tab') return;
        handledKeys.add(field);
      } else if (handledKeys.delete(field)) return;
      scatter(sparks.clientWidth * (.06 + Math.random() * .88), true);
    }
    function scatter(origin: number, small: boolean) {
      if (!particles?.length) return;
      const count = small ? 5 : particles.length;
      // Recycle the oldest trails first so a new key doesn't erase the preceding burst.
      for (let i = 0; i < count; i++) {
        const index = cursor;
        cursor = (cursor + 1) % particles.length;
        animations[index]?.cancel();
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
        animations[index] = particles[index].animate(frames, { duration, delay: (i % 4) * 19 });
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(layer);
    document.addEventListener('visibilitychange', sync);
    reduced.addEventListener('change', sync);
    // Capture before controls stop propagation. Portalled dialogs belong to the same panel.
    if (lamp) {
      document.addEventListener('click', brighten, { capture: true, passive: true });
      document.addEventListener('keydown', typing, { capture: true, passive: true });
      document.addEventListener('keyup', releaseKey, true);
      document.addEventListener('focusout', releaseKey, true);
      document.addEventListener('input', typing, { capture: true, passive: true });
    }
    return () => {
      observer.disconnect();
      cancelBurst();
      document.removeEventListener('click', brighten, true);
      document.removeEventListener('keydown', typing, true);
      document.removeEventListener('keyup', releaseKey, true);
      document.removeEventListener('focusout', releaseKey, true);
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
