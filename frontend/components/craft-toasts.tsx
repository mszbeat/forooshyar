'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, AlertTriangle, X, Info, CircleAlert } from '@/components/glyphs';

type Tone = 'success' | 'error' | 'info' | 'warning';
type Toast = { id: number; tone: Tone; title: string; message?: string };
type ToastApi = { push: (tone: Tone, title: string, message?: string) => void } & Record<Tone, (title: string, message?: string) => void>;
const ToastContext = createContext<ToastApi | null>(null);
const ICON = {success:Check, error:CircleAlert, warning:AlertTriangle, info:Info};
const COLORS = {success:'#67c6b1', error:'#ee8d88', warning:'#e9ba77', info:'#8cbfe2'};
const DURATION = {success:4200,error:5200,warning:5200,info:4200};
const PIXELS = Array.from({length:72},(_,i) => {
  const c=i%36, r=Math.floor(i/36);
  const jitter=(((r*73856093)^(c*19349663))>>>0)%1000/1000;
  return { threshold: Math.max(0,Math.min(1,(c+jitter*.9)/36)), tone: 35+Math.round(jitter*65) };
});

function ToastCard({ item, remove }: { item: Toast; remove: (id:number)=>void }) {
  const [remaining,setRemaining] = useState(1);
  const [closing,setClosing] = useState(false);
  const paused = useRef({hover:false,focus:false});
  const elapsed = useRef(0);
  const Icon = ICON[item.tone];
  useEffect(() => {
    if (closing) {
      const timer=window.setTimeout(()=>remove(item.id),240);
      return ()=>window.clearTimeout(timer);
    }
    let previous=performance.now();
    const timer=window.setInterval(()=>{
      const now=performance.now();
      if (!document.hidden && !paused.current.hover && !paused.current.focus) elapsed.current += Math.min(now-previous,140);
      previous=now;
      const left=Math.max(0,1-elapsed.current/DURATION[item.tone]);
      setRemaining(left);
      if (left<=0) setClosing(true);
    },100);
    return ()=>window.clearInterval(timer);
  },[closing,item,remove]);
  return <div className="craft-toast" data-tone={item.tone} data-closing={closing}
    style={{'--toast-color': COLORS[item.tone]} as React.CSSProperties}
    onPointerEnter={()=>{paused.current.hover=true}} onPointerLeave={()=>{paused.current.hover=false}}
    onFocusCapture={()=>{paused.current.focus=true}} onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget)) paused.current.focus=false}}>
    <div className="craft-toast-inner">
      <div className="craft-toast-copy" role={item.tone === 'error' ? 'alert' : 'status'}>
        <span className="craft-toast-icon"><Icon size={20} aria-hidden="true"/></span>
        <div><strong>{item.title}</strong>{item.message && <p>{item.message}</p>}</div>
      </div>
      <button className="craft-toast-close" type="button" aria-label="بستن اعلان" onClick={()=>setClosing(true)}><X size={16}/></button>
      <div className="craft-pixels" aria-hidden="true" dir="ltr">
        {PIXELS.map((p,i)=><i key={i} style={{opacity:p.threshold<1-remaining?.12:p.tone/100}}/>)}
      </div>
    </div>
  </div>;
}

export function ToastProvider({children}:{children:ReactNode}) {
  const [items,setItems] = useState<Toast[]>([]);
  const counter=useRef(0);
  const push=useCallback((tone:Tone,title:string,message?:string)=>{
    const id=++counter.current;
    setItems(list=>[...list,{id,tone,title,message}]);
  },[]);
  const remove=useCallback((id:number)=>setItems(list=>list.filter(t=>t.id!==id)),[]);
  const api=useMemo<ToastApi>(()=>({push,success:(t,m)=>push('success',t,m),error:(t,m)=>push('error',t,m),warning:(t,m)=>push('warning',t,m),info:(t,m)=>push('info',t,m)}),[push]);
  return <ToastContext.Provider value={api}>{children}<section aria-label="اعلان‌های وضعیت" className="craft-toast-host">{items.map(item=><ToastCard key={item.id} item={item} remove={remove}/>)}</section></ToastContext.Provider>;
}
export function useToast() {
  const context=useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside <ToastProvider>');
  return context;
}
