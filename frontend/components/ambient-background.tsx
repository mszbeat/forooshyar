'use client';

import { memo, useEffect, useState } from 'react';
import { MeshGradient } from '@paper-design/shaders-react';

const mix = (a: string, b: string, k: number) => '#' + [1,3,5].map(i =>
  Math.round(parseInt(a.slice(i,i+2),16)*(1-k)+parseInt(b.slice(i,i+2),16)*k).toString(16).padStart(2,'0')
).join('');
const palette = (t: string) => [mix(t,'#000000',.42),t,mix(t,'#ffffff',.38),mix(t,'#000000',.18),mix(t,'#ffffff',.12)];
const DARK = palette('#16444a'), LIGHT = palette('#b8d5d4');
const Shader = memo(function Shader({ light, paused }: { light: boolean; paused: boolean }) {
  // Craft 01: the same mesh shader at one-third resolution, scaled behind the interface.
  return <MeshGradient colors={light ? LIGHT : DARK} speed={paused ? 0 : .32} distortion={.75} swirl={.2}
    minPixelRatio={1} maxPixelCount={600_000} style={{width:'100%',height:'100%'}} />;
});

export function AmbientBackground() {
  const [state, setState] = useState({ light: false, paused: true, capable: false, quiet: true });
  useEffect(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const mobile = matchMedia('(max-width: 760px), (pointer: coarse)');
    const weak = (navigator.hardwareConcurrency || 8) <= 4 || ((navigator as Navigator & {deviceMemory?: number}).deviceMemory ?? 8) <= 4;
    let supported: boolean | undefined;
    function update() {
      const quiet = reduced.matches || mobile.matches || weak;
      if (!quiet && supported === undefined) {
        try {
          const context = document.createElement('canvas').getContext('webgl2',{failIfMajorPerformanceCaveat:true});
          supported = !!context;
          context?.getExtension('WEBGL_lose_context')?.loseContext();
        } catch { supported = false; }
      }
      setState({ light: document.documentElement.dataset.theme === 'light', paused: document.hidden || quiet, capable: !quiet && !!supported, quiet });
    }
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
    document.addEventListener('visibilitychange',update);
    reduced.addEventListener('change',update); mobile.addEventListener('change',update);
    update();
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange',update); reduced.removeEventListener('change',update); mobile.removeEventListener('change',update); };
  },[]);
  return <div className="ambient craft-ambient" aria-hidden="true" data-paused={state.paused} data-quiet={state.quiet}>
    <div className="craft-mesh-fallback" />
    {state.capable && <div className="craft-mesh"><Shader light={state.light} paused={state.paused} /></div>}
    <i /><i /><div className="craft-grain" />
  </div>;
}
