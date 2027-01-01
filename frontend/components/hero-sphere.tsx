'use client';

import { useEffect, useRef } from 'react';
import { observeScrollActivity } from '@/lib/scroll-activity';
import { createRenderer, type Renderer, type SphereMessage } from './sphere-renderer';

// Keep at most one frame in flight, even when software rendering is slow.
function startRenderer(canvas: HTMLCanvasElement, refresh: () => void, stop: () => void): Renderer | undefined {
  if (!canvas.transferControlToOffscreen || typeof Worker === 'undefined') return createRenderer(canvas);
  let worker: Worker;
  try {
    worker = new Worker(new URL('./sphere.worker.ts', import.meta.url));
  } catch {
    return createRenderer(canvas);
  }
  const surface = canvas.transferControlToOffscreen();
  let busy = false;
  let revision = 0, pending = 0;
  const send = (message: SphereMessage, transfer: Transferable[] = []) => worker.postMessage(message, transfer);
  worker.onerror = stop;
  worker.onmessage = ({ data }) => {
    if (data === 'unavailable') {
      stop();
      return;
    }
    busy = false;
    if (data === 'restored' || pending !== revision) refresh();
  };
  send({ type: 'init', canvas: surface }, [surface]);
  return {
    resize(...args) {
      revision++;
      send({ type: 'resize', args });
    },
    draw(...args) {
      if (busy) return;
      pending = revision;
      busy = true;
      send({ type: 'draw', args });
    },
    dispose: () => worker.terminate(),
  };
}

export function HeroSphere() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const scene = canvas.closest<HTMLElement>('.pin')!;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    let renderer: Renderer | undefined;
    let ready = false, idle = 0;
    let scrolling = false;
    let visible = false, frame = 0, last = 0, time = 0, slow = 0;
    let low = navigator.hardwareConcurrency <= 4, dirty = true;
    let x = 0, y = 0, targetX = 0, targetY = 0, radius = 1;
    let originX = 0, originY = 0, pulse = -10;

    function draw(now: number) {
      frame = 0;
      const elapsed = last ? now - last : 0;
      if (last && !dirty && elapsed < (low ? 48 : 30)) {
        frame = requestAnimationFrame(draw);
        return;
      }
      slow = elapsed > 55 ? slow + 1 : Math.max(0, slow - 1);
      if (!low && slow >= 10) low = dirty = true;
      if (dirty) {
        renderer ??= startRenderer(canvas, refresh, stop);
        if (!renderer) return;
        const { width, height } = canvas.getBoundingClientRect();
        if (!width || !height) return;
        radius = Math.max(width * .53, height * .84);
        canvas.parentElement!.style.setProperty('--radius', radius + 'px');
        const rgb = getComputedStyle(canvas).color.match(/\d+/g)?.map(Number) ?? [12, 73, 100];
        renderer.resize(width, height, radius, low, devicePixelRatio, rgb);
        dirty = false;
      }
      const dt = Math.min(64, elapsed) / 1000;
      last = now;
      time += dt;
      x += (targetX - x) * (1 - Math.exp(-5 * dt));
      y += (targetY - y) * (1 - Math.exp(-5 * dt));
      renderer!.draw(time * .075 + x * .26, .19 + y * .16, originX, originY, (time - pulse) * radius * 1.2);
      if (!reduce.matches) frame = requestAnimationFrame(draw);
    }
    function schedule() {
      cancelAnimationFrame(frame);
      last = 0;
      if (ready && visible && !document.hidden && (!scrolling || reduce.matches)) {
        frame = requestAnimationFrame(draw);
      }
    }
    function refresh() {
      dirty = true;
      if (reduce.matches) pulse = -10;
      schedule();
    }
    const unsubscribe = observeScrollActivity(active => {
      scrolling = active;
      if (!reduce.matches) schedule();
    });
    function follow(event: PointerEvent) {
      if (!visible || reduce.matches) return;
      targetX = event.clientX / innerWidth - .5;
      targetY = event.clientY / innerHeight - .5;
    }
    function leave() {
      targetX = targetY = 0;
    }
    function press(event: PointerEvent) {
      if (!visible || reduce.matches || event.button !== 0) return;
      const box = canvas.getBoundingClientRect();
      if (event.clientY < box.top || event.clientY > box.bottom) return;
      originX = event.clientX - box.left;
      originY = event.clientY - box.top;
      pulse = time;
    }
    function stop() {
      ready = false;
      cancelAnimationFrame(frame);
      renderer?.dispose();
    }
    function lost(event: Event) {
      event.preventDefault();
      cancelAnimationFrame(frame);
    }
    function restore() {
      renderer = undefined;
      refresh();
    }
    // The CSS horizon paints first. Defer GPU work until critical resources are ready.
    function enable() {
      ready = true;
      refresh();
    }
    function onLoad() {
      if (window.requestIdleCallback) idle = window.requestIdleCallback(enable, { timeout: 700 });
      else enable();
    }
    if (document.readyState === 'complete') onLoad();
    else window.addEventListener('load', onLoad);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    });
    const resize = new ResizeObserver(refresh);
    const theme = new MutationObserver(refresh);
    observer.observe(canvas);
    resize.observe(canvas);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-theme'] });
    scene.addEventListener('pointermove', follow, { passive: true });
    scene.addEventListener('pointerleave', leave);
    scene.addEventListener('pointerdown', press, { passive: true });
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restore);
    document.addEventListener('visibilitychange', schedule);
    reduce.addEventListener('change', refresh);
    return () => {
      window.removeEventListener('load', onLoad);
      if (idle) window.cancelIdleCallback(idle);
      unsubscribe();
      observer.disconnect();
      resize.disconnect();
      theme.disconnect();
      scene.removeEventListener('pointermove', follow);
      scene.removeEventListener('pointerleave', leave);
      scene.removeEventListener('pointerdown', press);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restore);
      document.removeEventListener('visibilitychange', schedule);
      reduce.removeEventListener('change', refresh);
      stop();
    };
  }, []);
  return (
    <div className="hero-sphere" aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}
