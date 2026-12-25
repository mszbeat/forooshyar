'use client';
import { useEffect,useRef,useState } from 'react';
import { useToast } from '@/components/craft-toasts';
import { supportRequest,type TicketList } from '@/lib/support';
import { faNum } from '@/lib/format';
export function SupportUnread({role}:{role:'seller'|'admin'}){
 const [count,setCount]=useState(0),previous=useRef<number|null>(null);
 const toast=useToast();
 useEffect(()=>{
  let alive=true;
  const refresh=async()=>{if(document.hidden)return;try{const data=await supportRequest<TicketList>(role,'/tickets?page=1');if(!alive)return;setCount(data.unread);if(previous.current!==null&&data.unread>previous.current&&!location.pathname.includes('/support'))toast.info(role==='admin'?'تیکت جدید دریافت شد':'پاسخ جدید پشتیبانی');previous.current=data.unread}catch{}};
  void refresh();const timer=setInterval(refresh,30000);document.addEventListener('visibilitychange',refresh);
  return()=>{alive=false;clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
 },[role,toast]);
 return count>0?<span className="badge b-amber" aria-label={faNum(count)+' تیکت خوانده نشده'}>{faNum(count)}</span>:null;
}
