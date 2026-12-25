'use client';

import { useId, useRef, useState, type CSSProperties } from 'react';
import { FileSpreadsheet, FileText, Upload, Check, X } from 'lucide-react';
import { faNum } from '@/lib/format';

type Props = {
  file: File | null; accept: string; formats: readonly string[];
  hint: string; busy: boolean; completed: boolean;
  onSelect: (file: File)=>void; onClear:()=>void;
};
// Craft 09: seeded field of format tiles, with an empty squircle for the drop target.
function mulberry32(seed:number) { return () => { seed|=0; seed=seed+0x6D2B79F5|0; let t=Math.imul(seed^seed>>>15,1|seed); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }
const rand=mulberry32(0x5eed42);
const candidates=Array.from({length:420},()=> {
  const x=rand()*1.36-.18,y=rand()*1.36-.18;
  const distance=Math.hypot((x-.5)*1.25,y-.5);
  return {x,y,distance,size:30+Math.min(1,distance*1.6)*26,rotation:rand()*46-23,format: Math.floor(rand()*20)};
}).filter(p=>Math.pow(Math.abs(p.x-.5)/.205,3)+Math.pow(Math.abs(p.y-.5)/.26,3)>=1).sort((a,b)=>a.distance-b.distance);
const tiles:typeof candidates=[];
for(const p of candidates) {
  if(tiles.length>=84) break;
  if(tiles.every(q=>Math.hypot((p.x-q.x)*560,(p.y-q.y)*330)>(p.size+q.size)*.48+6)) tiles.push(p);
}
// Prolate cycloid spring from the source demo; the moving stroke indicates real pending state.
const W=540,H=54,R=12.5,P=33;
let coil='',length=0,previous:[number,number]|null=null;
for(let t=-2*Math.PI;t<=2*Math.PI*(W/P+1.5);t+=.16) {
  const x=P/(2*Math.PI)*t-R*Math.sin(t), y=27+5*Math.sin(t*.5)-R*Math.cos(t);
  coil+=(previous?'L':'M')+x.toFixed(2)+' '+y.toFixed(2)+' ';
  if(previous)length+=Math.hypot(x-previous[0],y-previous[1]);
  previous=[x,y];
}
export function CraftFileUpload({file,accept,formats,hint,busy,completed,onSelect,onClear}:Props) {
  const input=useRef<HTMLInputElement>(null), depth=useRef(0);
  const [dragging,setDragging]=useState(false);
  const gradient=useId();
  const active=file?.name.split('.').pop()?.toUpperCase();
  return <div className="craft-upload" data-drag={dragging} data-busy={busy} data-completed={completed}>
    <div className="craft-upload-tray"
      onDragEnter={e=>{e.preventDefault();depth.current++;if(!busy)setDragging(true)}}
      onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect=busy?'none':'copy'}}
      onDragLeave={e=>{e.preventDefault();depth.current=Math.max(0,depth.current-1);if(!depth.current)setDragging(false)}}
      onDrop={e=>{e.preventDefault();depth.current=0;setDragging(false);if(!busy&&e.dataTransfer.files[0])onSelect(e.dataTransfer.files[0])}}>
      <div className="craft-upload-field" aria-hidden="true">
        {tiles.map((p,i)=>{const format=formats[p.format%formats.length];const Icon=format==='XLSX'?FileSpreadsheet:FileText;return <span key={i} data-format={format} data-active={active===format}
          style={{left:p.x*100+'%',top:p.y*100+'%','--tile-size':(p.size/560*100)+'%', '--tile-rotation':p.rotation+'deg'} as CSSProperties}>
          <Icon size={15}/><b>{format}</b></span>})}
      </div>
      <button className="craft-upload-target" type="button" disabled={busy} onClick={()=>input.current?.click()} aria-label="انتخاب فایل کاتالوگ" aria-busy={busy}>
        <span className="craft-upload-icon">{completed?<Check size={26}/>:<Upload size={27}/>}</span>
        <strong>{busy?'در حال پردازش…':dragging?'فایل را رها کنید':completed?'فایل پردازش شد':file?'تغییر فایل':'فایل را انتخاب کنید'}</strong>
        <small>{dragging?hint:'یا اینجا بکشید و رها کنید'}</small>
      </button>
      <input ref={input} type="file" accept={accept} hidden disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f)onSelect(f);e.target.value=''}}/>
    </div>
    <div className="craft-upload-meta">
      {file?<><span className="craft-file-label"><FileSpreadsheet size={20}/><span><b dir="auto">{file.name}</b><small>{faNum(Math.max(1,Math.round(file.size/1024)))} کیلوبایت · {active}</small></span></span>
        <button type="button" className="btn btn-ghost btn-icon" aria-label="حذف فایل" disabled={busy} onClick={onClear}><X size={17}/></button></>:<span className="muted small">{hint}</span>}
    </div>
    {file&&<div className="craft-coil" role="status" aria-live="polite">
      <svg viewBox={`0 0 ${W} ${H}`} direction="ltr" aria-hidden="true">
        <defs><linearGradient id={gradient}><stop offset="0" stopColor="var(--brand)" stopOpacity="0"/><stop offset=".12" stopColor="var(--brand)"/><stop offset=".88" stopColor="var(--brand)"/><stop offset="1" stopColor="var(--brand)" stopOpacity="0"/></linearGradient></defs>
        <path d={coil} fill="none" stroke="var(--line-strong)" strokeWidth="1.5"/>
        <path className="craft-coil-progress" d={coil} fill="none" stroke={`url(#${gradient})`} strokeWidth="2.5" strokeLinecap="round" strokeDasharray={busy?`${length*.24} ${length*.76}`:length} strokeDashoffset={completed?0:busy?length:length} style={{'--coil-length':length} as CSSProperties}/>
      </svg><small>{busy?'در حال ارسال و پردازش فایل…':completed?'پردازش پایان یافت':'آمادهٔ بارگذاری'}</small>
    </div>}
  </div>;
}
