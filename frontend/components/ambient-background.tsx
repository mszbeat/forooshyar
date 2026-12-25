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
    let base=[8,8,9],surface=[20,20,22],accent=[128,201,208];
    const rgb=(value:string,fallback:number[])=>/^#[0-9a-f]{6}$/i.test(value.trim())?[1,3,5].map(i=>parseInt(value.trim().slice(i,i+2),16)):fallback;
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
        // Dark folds are predominantly neutral; the accent only catches the crest.
        for(let c=0;c<3;c++){
          const tint=light?.015:.038;
          data[i+c]=base[c]+(surface[c]-base[c])*(.16+lum*.9)+(accent[c]-base[c])*ridge*tint+grain;
        }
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
      const style=getComputedStyle(document.documentElement);
      base=rgb(style.getPropertyValue('--site-bg'),light?[244,246,247]:[8,8,9]);
      surface=rgb(style.getPropertyValue('--site-surface'),light?[255,255,255]:[20,20,22]);
      accent=rgb(style.getPropertyValue('--site-accent'),light?[7,109,117]:[128,201,208]);
      canvas!.width=small.matches||weak?144:240;canvas!.height=small.matches||weak?100:156;
      draw(phase);last=performance.now();
      if(!document.hidden&&!reduce.matches)frame=requestAnimationFrame(tick);
    }
    const observer=new MutationObserver(refresh);
    observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','style']});
    reduce.addEventListener('change',refresh);small.addEventListener('change',refresh);document.addEventListener('visibilitychange',refresh);
    refresh();
    return()=>{cancelAnimationFrame(frame);observer.disconnect();reduce.removeEventListener('change',refresh);small.removeEventListener('change',refresh);document.removeEventListener('visibilitychange',refresh);};
  },[]);
  return <div className="ambient craft-ambient silk-ambient" aria-hidden="true"><div className="silk-fallback"/><canvas ref={ref}/><div className="silk-lights"/></div>;
}
