'use client';

import { useEffect, useRef } from 'react';

// Limit the moving layers to their own section. The base gradient also works without JS.
export function AmbientBackground({ lamp = false }: { lamp?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const layer = ref.current!;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let pulse: Animation | undefined;
    let visible = false;
    function sync() {
      const active = visible && !document.hidden && !reduced.matches && 'WebGL2RenderingContext' in window;
      layer.dataset.active = String(active);
      if (!active) pulse?.cancel();
    }
    function brighten() {
      if (layer.dataset.active !== 'true') return;
      pulse?.cancel();
      pulse = layer.animate([{ opacity: 1 }, { opacity: 1 / 1.3 }], {
        duration: 1000, easing: 'cubic-bezier(.15,.55,.3,1)',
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
      pulse?.cancel();
      document.removeEventListener('click', brighten, true);
      document.removeEventListener('visibilitychange', sync);
      reduced.removeEventListener('change', sync);
    };
  }, [lamp]);
  return <div ref={ref} aria-hidden="true" className={lamp ? 'panel-lamp' : 'ambient-wash'}><i /></div>;
}
