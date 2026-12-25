'use client';
import { useEffect, useRef } from 'react';

// Low-resolution satin lighting: warped folds, soft self-shadow and specular ridges.
// Render independently of React; stop drawing in inactive tabs and reduced-motion mode.
export function AmbientBackground() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas=ref.current, ctx=canvas?.getContext('2d',{alpha:false});
    if(!canvas||!ctx)return;
    const reduce=matchMedia('(prefers-reduced-motion: reduce)'), small=matchMedia('(max-width:760px)');
    let frame=0,last=0,phase=0,light=false;
    const weak=(navigator.hardwareConcurrency||8)<=4;
    function draw(t:number){
      if(!canvas||!ctx)return;
      const w=canvas.width,h=canvas.height, pixels=ctx.createImageData(w,h), data=pixels.data;
      // Twist the cloth along a fluid, diagonally sloping axis. Highlight only the convex peaks.
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const u=x/w,v=y/h;
        const a=u*5.5+v*3.2+1.35*Math.sin(v*4.8-u*1.9+t*.55)+.65*Math.sin(u*2.7+v*6.2-t*.4);
        const fold=Math.sin(a*2.3+t*.42+.45*Math.sin(a*1.7-v*4));
        const ridge=Math.pow(Math.max(0,fold),9), shadow=(1+Math.sin(a*2.3+t*.42-.72))/2;
        const glow=.18+.24*Math.sin(u*3.1-v*1.9+t*.22)**2;
        const lum=glow+ridge*.43+shadow*.17;
        const grain=((x*37+y*71)%19-9)*.13;
        const i=(y*w+x)*4;
        data[i]=light?150+91*lum+grain:7+29*lum+grain;
        data[i+1]=light?177+71*lum+grain:17+78*lum+grain;
        data[i+2]=light?178+73*lum+grain:20+84*lum+grain;
        data[i+3]=255;
      }
      ctx.putImageData(pixels,0,0);
    }
    function tick(now:number){
      if(document.hidden||reduce.matches)return;
      if(now-last> (small.matches||weak?140:48)){
        phase+=Math.min(now-last,160)*.00042;last=now;draw(phase);
      }
      frame=requestAnimationFrame(tick);
    }
    function refresh(){
      cancelAnimationFrame(frame);
      document.documentElement.dataset.motionPaused=String(document.hidden||reduce.matches);
      light=document.documentElement.dataset.theme==='light';
      canvas!.width=small.matches||weak?144:240;canvas!.height=small.matches||weak?100:156;
      draw(phase);last=performance.now();
      if(!document.hidden&&!reduce.matches)frame=requestAnimationFrame(tick);
    }
    const observer=new MutationObserver(refresh);
    observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
    reduce.addEventListener('change',refresh);small.addEventListener('change',refresh);document.addEventListener('visibilitychange',refresh);
    refresh();
    return()=>{cancelAnimationFrame(frame);observer.disconnect();reduce.removeEventListener('change',refresh);small.removeEventListener('change',refresh);document.removeEventListener('visibilitychange',refresh);};
  },[]);
  return <div className="ambient craft-ambient silk-ambient" aria-hidden="true"><div className="silk-fallback"/><canvas ref={ref}/><div className="silk-lights"/></div>;
}
