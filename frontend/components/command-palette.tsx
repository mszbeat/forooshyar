'use client';

import { useEffect, useId, useRef, useState, type ComponentType } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, CornerDownLeft, Search, X } from '@/components/glyphs';

type Group = { label:string; items: readonly { label:string; href:string; icon:ComponentType<{size?:number}> }[] };
const normalize=(s:string)=>s.toLowerCase().replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[آأإ]/g,'ا').replace(/[\u064b-\u065f\u200c\s-]/g,'');
export function CommandPalette({groups}:{groups:readonly Group[]}) {
  const router=useRouter(), dialog=useRef<HTMLDialogElement>(null), input=useRef<HTMLInputElement>(null), trigger=useRef<HTMLButtonElement>(null);
  const titleId=useId(), resultId=useId();
  const [query,setQuery]=useState(''),[active,setActive]=useState(0);
  const hits=groups.flatMap(g=>g.items.map(item=>({...item,group:g.label}))).filter(item=>normalize(item.label+' '+item.group+' '+item.href).includes(normalize(query)));
  const current=Math.min(active,Math.max(0,hits.length-1));
  function open() { if(!dialog.current?.open) {setQuery('');setActive(0);dialog.current?.showModal();input.current?.focus();} }
  function close() { dialog.current?.close(); }
  function go(href:string) { close();router.push(href); }
  useEffect(()=>{
    function key(e:KeyboardEvent) {if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){if(!dialog.current?.open && document.querySelector('[aria-modal=true]'))return;e.preventDefault();dialog.current?.open?close():open();}}
    document.addEventListener('keydown',key);return ()=>document.removeEventListener('keydown',key);
  },[]);
  useEffect(()=>{if(dialog.current?.open) dialog.current.querySelector('[data-active="true"]')?.scrollIntoView({block:'nearest'});},[current,query]);
  return <>
    <button ref={trigger} className="btn btn-ghost craft-command-trigger" type="button" aria-label="جست‌وجوی سریع (Ctrl یا Command K)" onClick={open}><Search size={19}/><kbd dir="ltr">Ctrl K</kbd></button>
    <dialog ref={dialog} className="craft-command" aria-labelledby={titleId} onClose={()=>trigger.current?.focus()} onClick={e=>{if(e.target===e.currentTarget)close()}}>
      <div className="craft-command-content">
        <div className="craft-command-head"><Search size={23}/><div><h2 id={titleId}>جست‌وجوی سریع</h2>
          <input ref={input} value={query} onChange={e=>{setQuery(e.target.value);setActive(0)}} placeholder="نام صفحه را جست‌وجو کنید" autoComplete="off" role="combobox" aria-expanded="true" aria-controls={resultId} aria-activedescendant={hits[current]?`${resultId}-${current}`:undefined} aria-label="جست‌وجوی صفحات"
            onKeyDown={e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setActive(Math.max(0,Math.min(hits.length-1,current+(e.key==='ArrowDown'?1:-1))));}else if(e.key==='Enter'&&hits[current]){e.preventDefault();go(hits[current].href)}}}/>
        </div><button type="button" className="btn btn-ghost btn-icon" aria-label="بستن جست‌وجو" onClick={close}><X size={19}/></button></div>
        <div id={resultId} role="listbox" aria-label="صفحات" className="craft-command-results">
          {hits.map((item,i)=><div key={item.href}>
            {(i===0||hits[i-1].group!==item.group)&&<p className="craft-command-group">{item.group}</p>}
            <button type="button" role="option" aria-selected={i===current} id={`${resultId}-${i}`} data-active={i===current} onPointerMove={()=>setActive(i)} onClick={()=>go(item.href)}><item.icon size={19}/><span>{item.label}</span>{i===current&&<CornerDownLeft size={17}/>}</button>
          </div>)}
          {!hits.length&&<p className="craft-command-empty">صفحه‌ای پیدا نشد.</p>}
        </div>
        <div className="craft-command-foot"><span><ArrowUp size={13}/><ArrowDown size={13}/> حرکت</span><span><CornerDownLeft size={13}/> انتخاب</span><span><kbd>Esc</kbd> بستن</span></div>
      </div>
    </dialog>
  </>;
}
