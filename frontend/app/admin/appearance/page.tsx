'use client';
import { useEffect,useState } from 'react';
import { Check, Crown, Palette, RotateCcw, Save, Moon, Sun, ArrowUpRight, MessageCircle, Package, Bell } from 'lucide-react';
import { useToast } from '@/components/craft-toasts';
import { getAppearance,saveAppearance } from '@/lib/appearance';
import { publishAppearance } from '@/components/appearance-provider';
import { defaultAppearance,labels,colorKeys,colorIssue,onColor, type AppearancePalette,type PaletteMode,type ColorKey } from '@/lib/appearance-palette';
function HexField({label,value,onChange}:{label:string;value:string;onChange:(v:string)=>void}){
 const [text,setText]=useState(value);
 useEffect(()=>setText(value),[value]);
 return <input className="appearance-hex" dir="ltr" spellCheck={false} aria-label={label+' (کد هگز)'} value={text.toUpperCase()} maxLength={7} onChange={e=>{const v=e.target.value;setText(v);if(/^#[0-9a-f]{6}$/i.test(v))onChange(v.toLowerCase())}} onBlur={()=>setText(value)}/>;
}
export default function AppearancePage(){
 const [mode,setMode]=useState<PaletteMode>('dark'),[draft,setDraft]=useState<AppearancePalette>(defaultAppearance),[saved,setSaved]=useState<AppearancePalette>(defaultAppearance),[loading,setLoading]=useState(true),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const toast=useToast();
 async function load(){setLoading(true);setError('');try{const p=await getAppearance(true)||defaultAppearance;setDraft(p);setSaved(p);setLoaded(true)}catch(e){setError((e as Error).message)}finally{setLoading(false)}}
 useEffect(()=>{void load()},[]);
 const current=draft[mode],dirty=JSON.stringify(draft)!==JSON.stringify(saved),issue=colorIssue(draft.dark)||colorIssue(draft.light);
 const update=(k:ColorKey,v:string)=>setDraft(p=>({...p,[mode]:{...p[mode],[k]:v}}));
 async function save(){setBusy(true);setError('');try{const p=await saveAppearance(draft);setSaved(p);setDraft(p);publishAppearance(p);toast.success('ظاهر سایت ذخیره شد','رنگ‌ها برای تمام کاربران اعمال می‌شوند.')}catch(e){setError((e as Error).message);toast.error('ذخیره ناموفق',(e as Error).message)}finally{setBusy(false)}}
 return <div className="appearance-workspace">
  <header className="appearance-heading"><div><span className="feature-kicker"><Palette size={17}/> شخصی‌سازی سلورا</span><h2>تنظیم پالت سایت</h2><p className="muted">رنگ‌بندی سایت، پنل فروشنده و مدیریت را تغییر دهید. پیش‌نمایش، قبل از ذخیره به‌روز می‌شود.</p></div><div className="row"><button className="btn btn-outline" disabled={busy||loading||!loaded} onClick={()=>setDraft(defaultAppearance)}><RotateCcw size={16}/> پیش‌فرض‌ها</button><button className="btn btn-primary" disabled={busy||loading||!loaded||!dirty||!!issue} onClick={save}><Save size={16}/>{busy?'در حال ذخیره…':'اعمال و ذخیره'}</button></div></header>
  {error&&<div className="alert alert-error" role="alert">{error}<button className="btn btn-ghost" onClick={load} disabled={loading||busy}>تلاش مجدد</button></div>}
  {loading?<div className="card feature-empty">در حال دریافت رنگ‌ها…</div>:<div className="appearance-grid">
   <section className="card appearance-editor"><div className="appearance-panel-title"><h3>پالت رنگی</h3><span className={dirty?'badge b-amber':'badge b-green'}>{dirty?'ذخیره نشده':'ذخیره شده'}</span></div>
    <div className="appearance-tabs" role="group" aria-label="تم مورد ویرایش"><button className={'btn '+(mode==='dark'?'btn-primary':'btn-ghost')} aria-pressed={mode==='dark'} onClick={()=>setMode('dark')}><Moon size={18}/> تم تیره</button><button className={'btn '+(mode==='light'?'btn-primary':'btn-ghost')} aria-pressed={mode==='light'} onClick={()=>setMode('light')}><Sun size={18}/> تم روشن</button></div>
    {colorKeys.map(k=><div key={k} className="appearance-color"><div><strong>{labels[k][0]}</strong><small>{labels[k][1]}</small></div><span className="appearance-color-value" dir="ltr"><HexField label={labels[k][0]} value={current[k]} onChange={v=>update(k,v)}/><input aria-label={labels[k][0]} type="color" value={current[k]} onChange={e=>update(k,e.target.value)}/></span></div>)}
    {issue&&<p className="alert alert-error" role="status">{issue}</p>}
    <button className="btn btn-ghost" disabled={!dirty||busy} onClick={()=>setDraft(saved)}>لغو تغییرات ذخیره‌نشده</button>
   </section>
   <section className="card appearance-preview-card"><div className="appearance-panel-title"><h3>پیش‌نمایش زنده</h3><span className="muted small">{mode==='dark'?'تم تیره':'تم روشن'}</span></div>
    <div className="appearance-sample" style={{background:current.background,color:current.text,'--sample-surface':current.surface,'--sample-accent':current.accent,'--sample-highlight':current.highlight,'--sample-primary':current.primary,'--sample-on':onColor(current.primary)} as React.CSSProperties}>
     <div className="sample-nav"><span><Palette size={18}/> سلورا</span><Bell size={16}/></div><div className="sample-overview"><div><small>استودیو فروش</small><h3>نمای کلی فروشگاه</h3></div><button type="button" className="sample-action" disabled><Package size={15}/> محصول جدید</button></div>
     <div className="sample-metrics"><article><MessageCircle size={18}/><small>گفت‌وگوها</small><strong>۲۴</strong></article><article><Package size={18}/><small>سفارش‌ها</small><strong>۱۲</strong></article></div>
     <div className="sample-promo"><Crown size={24}/><div><strong>اشتراک سلورا</strong><small>امکانات بیشتر برای فروشگاه</small></div><ArrowUpRight size={17}/></div>
     <div className="sample-message"><Check size={17}/> رنگ‌ دکمه و متن قابل مشاهده است.</div>
    </div><p className="muted small">امکان بازگشت به پالت پیش‌فرض همیشه وجود دارد. فوتر اصلی برای حفظ ظاهر مشکی ثابت می‌ماند.</p>
   </section>
  </div>}
 </div>
}
