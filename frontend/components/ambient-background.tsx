'use client';
import { useEffect, useRef } from 'react';
import { silkFragment, silkSize, silkVertex, type SilkPalette } from '@/lib/silk-wave';

function createRenderer(canvas:HTMLCanvasElement) {
  const gl=canvas.getContext('webgl',{alpha:false,antialias:false,depth:false,stencil:false,powerPreference:'low-power',failIfMajorPerformanceCaveat:true});
  if(!gl)return null;
  const shader=(type:number,source:string)=>{
    const s=gl.createShader(type);
    if(!s)return null;
    gl.shaderSource(s,source);gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){gl.deleteShader(s);return null;}
    return s;
  };
  const vert=shader(gl.VERTEX_SHADER,silkVertex),frag=shader(gl.FRAGMENT_SHADER,silkFragment);
  const program=gl.createProgram();
  if(!program||!vert||!frag){if(vert)gl.deleteShader(vert);if(frag)gl.deleteShader(frag);if(program)gl.deleteProgram(program);return null;}
  gl.attachShader(program,vert);gl.attachShader(program,frag);gl.linkProgram(program);
  gl.deleteShader(vert);gl.deleteShader(frag);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){gl.deleteProgram(program);return null;}
  const buffer=gl.createBuffer();
  if(!buffer){gl.deleteProgram(program);return null;}
  gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  const pos=gl.getAttribLocation(program,'position');gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
  const uniforms=Object.fromEntries(['resolution','time','base','surface','accent','textColor'].map(name=>[name,gl.getUniformLocation(program,name)]));
  const color=(key:string,value:number[])=>gl.uniform3fv(uniforms[key],value.map(x=>x/255));
  return {
    palette(p:SilkPalette){color('base',p.base);color('surface',p.surface);color('accent',p.accent);color('textColor',p.text);},
    draw(t:number){
      gl.viewport(0,0,canvas.width,canvas.height);gl.uniform2f(uniforms.resolution,canvas.width,canvas.height);gl.uniform1f(uniforms.time,t);
      gl.drawArrays(gl.TRIANGLES,0,3);
    },
    dispose(){gl.deleteBuffer(buffer);gl.deleteProgram(program);}
  };
}

// Preserve the previous wave deformation. Render it in a fragment shader instead
// of repeatedly calculating pixels on the main thread. If WebGL is unavailable,
// two stills from the same wave field cross-fade without per-frame CPU painting.
export function AmbientBackground() {
  const rootRef=useRef<HTMLDivElement>(null),gpuRef=useRef<HTMLCanvasElement>(null);
  const firstRef=useRef<HTMLCanvasElement>(null),secondRef=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    const root=rootRef.current,canvas=gpuRef.current,first=firstRef.current,second=secondRef.current;
    if(!root||!canvas||!first||!second)return;
    const reduce=matchMedia('(prefers-reduced-motion: reduce)'),mobile=matchMedia('(max-width:760px),(pointer:coarse)');
    let renderer:ReturnType<typeof createRenderer>=null;
    const init=()=>{try{return createRenderer(canvas);}catch{return null;}};
    renderer=init();
    let frame=0,phase=0,last=0,resizeFrame=0;
    const weak=()=>mobile.matches||(navigator.hardwareConcurrency||8)<=4;
    const palette=():SilkPalette=>{
      const style=getComputedStyle(document.documentElement);
      const rgb=(key:string,fallback:number[])=>{
        const value=style.getPropertyValue(key).trim();
        return /^#[0-9a-f]{6}$/i.test(value)?[1,3,5].map(i=>parseInt(value.slice(i,i+2),16)):fallback;
      };
      return {base:rgb('--site-bg',[0,0,0]),surface:rgb('--site-surface',[10,10,10]),accent:rgb('--site-accent',[6,178,103]),text:rgb('--site-text',[255,255,255])};
    };
    let worker: Worker | null = null;
    let lastRender = '';
    function renderFallback(palette: SilkPalette) {
      const { width, height } = silkSize(root!.clientWidth, root!.clientHeight, 1, weak(), true);
      // A new palette or viewport supersedes both previous frames.
      worker?.terminate();
      try {
        const job = new Worker(new URL('../lib/silk.worker.ts', import.meta.url));
        worker = job;
        job.onerror = () => { job.terminate(); root!.dataset.renderer = 'static'; };
        const lastLayer = reduce.matches ? 0 : 1;
        job.onmessage = ({ data: { pixels, layer } }) => {
          if (worker !== job) return;
          const target = layer ? second! : first!;
          target.width = width;
          target.height = height;
          target.getContext('2d', { alpha: false })?.putImageData(new ImageData(pixels, width, height), 0, 0);
          if (layer === lastLayer) { job.terminate(); worker = null; }
        };
        for (let layer = 0; layer <= lastLayer; layer++) {
          job.postMessage({ width, height, palette, phase: phase + layer * 1.6, layer });
        }
      } catch {
        // A restrictive worker policy must not prevent use of the forms.
        root!.dataset.renderer = 'static';
      }
    }
    function tick(now:number){
      if(!renderer||document.hidden||reduce.matches)return;
      const interval=weak()?1000/30:1000/60;
      const delta=now-last;
      if(delta>=interval-.75){phase+=Math.min(delta,100)*.00042;last=now;renderer.draw(phase);}
      frame=requestAnimationFrame(tick);
    }
    function pause(){
      cancelAnimationFrame(frame);
      document.documentElement.dataset.motionPaused=String(document.hidden||reduce.matches);
      if(renderer&&!document.hidden&&!reduce.matches){last=performance.now();frame=requestAnimationFrame(tick);}
    }
    function refresh(){
      const p=palette();
      const key = JSON.stringify([p, root!.clientWidth, root!.clientHeight, window.devicePixelRatio, weak(), !!renderer, reduce.matches]);
      if (key === lastRender) return;
      lastRender = key;
      cancelAnimationFrame(frame);
      if(renderer){
        worker?.terminate(); worker = null;
        root!.dataset.renderer='gpu';
        const size=silkSize(root!.clientWidth,root!.clientHeight,window.devicePixelRatio||1,weak());
        canvas!.width=size.width;canvas!.height=size.height;
        renderer.palette(p);renderer.draw(phase);
      }else{
        root!.dataset.renderer='fallback';
        renderFallback(p);
      }
      pause();
    }
    function schedule(){cancelAnimationFrame(resizeFrame);resizeFrame=requestAnimationFrame(refresh);}
    function lost(event:Event){event.preventDefault();renderer=null;refresh();}
    function restored(){renderer=init();refresh();}
    canvas.addEventListener('webglcontextlost',lost);canvas.addEventListener('webglcontextrestored',restored);
    const observer=new MutationObserver(schedule);
    observer.observe(document.documentElement,{attributes:true,attributeFilter:['style','data-theme']});
    mobile.addEventListener('change',schedule);reduce.addEventListener('change',schedule);
    window.addEventListener('resize',schedule);document.addEventListener('visibilitychange',pause);
    refresh();
    return()=>{
      cancelAnimationFrame(frame);cancelAnimationFrame(resizeFrame);renderer?.dispose();worker?.terminate();observer.disconnect();
      mobile.removeEventListener('change',schedule);reduce.removeEventListener('change',schedule);
      window.removeEventListener('resize',schedule);document.removeEventListener('visibilitychange',pause);
      canvas.removeEventListener('webglcontextlost',lost);canvas.removeEventListener('webglcontextrestored',restored);
    };
  },[]);
  return <div ref={rootRef} className="ambient craft-ambient silk-ambient" aria-hidden="true">
    <div className="silk-folds">
      <canvas ref={gpuRef} className="silk-gpu"/>
      <canvas ref={firstRef} className="silk-still silk-still-first"/>
      <canvas ref={secondRef} className="silk-still silk-still-second"/>
    </div>
  </div>;
}
