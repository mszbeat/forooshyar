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
    function cancelBurst() {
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
      animations.push(layer.animate([{ opacity: 1 }, { opacity: 1 / 1.3 }], {
        duration: 1000, easing: 'cubic-bezier(.15,.55,.3,1)',
      }));
      // Reuse a bounded set of particles. Each falls away from the bar on a short arc.
      particles?.forEach((particle, i) => {
        const dx = (Math.random() - .5) * 148;
        const dy = 20 + Math.random() * 62;
        const start = (origin * bar.width) + (Math.random() - .5) * 20;
        const tilt = Math.atan2(-dx, dy);
        const frames = [0, .18, .45, .72, 1].map(t => ({
          offset: t,
          opacity: t < .45 ? 1 : (1 - t) / .55,
          transform: `translate3d(${start + dx*t}px,${dy*t + 39*t*t - 4}px,0) rotate(${tilt*(1-t*.55)}rad) scale(${1-t*.6})`,
        }));
        animations.push(particle.animate(frames, { duration: 330 + Math.random()*310, delay: (i%4)*19 }));
      });
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(layer);
    document.addEventListener('visibilitychange', sync);
    reduced.addEventListener('change', sync);
    // Capture before controls stop propagation. Portalled dialogs belong to the same panel.
    if (lamp) document.addEventListener('click', brighten, { capture: true, passive: true });
    return () => {
      observer.disconnect();
      cancelBurst();
      document.removeEventListener('click', brighten, true);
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
