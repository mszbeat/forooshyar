'use client';
import { useEffect } from 'react';

// Paint the satin gradients once. Only a transform of the oversized layer
// moves afterwards; no frame-by-frame canvas, upscaling or blur on any device.
export function AmbientBackground() {
  useEffect(() => {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => {
      document.documentElement.dataset.motionPaused = String(document.hidden || reduce.matches);
    };
    update();
    reduce.addEventListener('change', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      reduce.removeEventListener('change', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return <div className="ambient craft-ambient silk-ambient" aria-hidden="true"><div className="silk-folds"/></div>;
}
