import { API_BASE, tokenStore } from './api';
import { adminToken } from './admin';
export type Contacts={phone:string;email:string;telegram:string;instagram:string;hours:string};
export type Ticket={id:string;subject:string;category:string;status:'OPEN'|'ANSWERED'|'CLOSED';userUnread:boolean;adminUnread:boolean;createdAt:string;updatedAt:string;owner?:{email:string}|null;messages?:Message[]};
export type Message={id:string;sender:'USER'|'ADMIN';body:string;fileName?:string;createdAt:string};
export type TicketList={items:Ticket[];total:number;unread:number;page:number};
export type UnreadTickets={items:Ticket[];total:number};
export type Role='admin'|'seller';
export const categories:Record<string,string>={technical:'مشکل فنی',billing:'اشتراک و پرداخت',order:'سفارش',account:'حساب کاربری',other:'سایر'};
export const statuses={OPEN:'باز',ANSWERED:'پاسخ داده شده',CLOSED:'بسته'};
export const supportPath=(role:Role|'public')=>role==='public'?'/support':'/'+role+'/support';
export class SupportError extends Error{constructor(message:string,public status:number){super(message)}}
const headersFor=(role:Role|'public')=>{const token=role==='admin'?adminToken.get():role==='seller'?tokenStore.get():null;return token?{Authorization:'Bearer '+token}:{} as Record<string,string>};
export async function supportRequest<T>(role:Role|'public',path:string,options:{method?:string;body?:FormData|Record<string,unknown>;blob?:boolean;signal?:AbortSignal}={}):Promise<T>{
 const form=options.body instanceof FormData;
 const response=await fetch(API_BASE+supportPath(role)+path,{method:options.method??'GET',headers:{...headersFor(role),...(options.body&&!form?{'Content-Type':'application/json'}:{})},body:options.body?(form?options.body as FormData:JSON.stringify(options.body)):undefined,cache:'no-store',signal:options.signal});
 if(!response.ok){const data=await response.json().catch(()=>({}));throw new SupportError(typeof data.message==='string'?data.message:'ارتباط با پشتیبانی برقرار نشد.',response.status);}
 return (options.blob?response.blob():response.json()) as Promise<T>;
}
// Authenticated fetch-based SSE avoids putting a JWT in a URL. Connections may
// be terminated by serverless hosting; caller reconnects and reloads snapshots.
export async function streamSupport(role:Role, signal:AbortSignal, onEvent:(type:string)=>void){
 const response=await fetch(API_BASE+supportPath(role)+'/events',{headers:{...headersFor(role),Accept:'text/event-stream'},cache:'no-store',signal});
 if(!response.ok||!response.body)throw new SupportError('اتصال زنده برقرار نشد.',response.status);
 const reader=response.body.getReader(), decoder=new TextDecoder();let buffer='';
 try{while(!signal.aborted){const {done,value}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});buffer=buffer.replace(/\r\n/g,'\n');let index:number;while((index=buffer.indexOf('\n\n'))!==-1){const block=buffer.slice(0,index);buffer=buffer.slice(index+2);const data=block.split('\n').filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n');if(data){try{const event=JSON.parse(data);if(typeof event.type==='string')onEvent(event.type)}catch{/* ignore malformed event */}}}if(buffer.length>65536)throw new Error('Invalid event stream');}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
export async function claimLegacyTickets(){
 const storageKey='sellora.support.keys';
 let keys:unknown;try{keys=JSON.parse(localStorage.getItem(storageKey)||'[]')}catch{return}
 if(!Array.isArray(keys))return;
 let claimed=false;
 const keep=[];
 for(const row of keys){
  if(!row||typeof row.id!=='string'||typeof row.key!=='string')continue;
  try{await supportRequest('seller','/claim',{method:'POST',body:{id:row.id,key:row.key}});claimed=true}catch{keep.push(row)}
 }
 // Failed or unverifiable proofs are not removed. Admin retains all old tickets.
 try{if(keep.length)localStorage.setItem(storageKey,JSON.stringify(keep));else localStorage.removeItem(storageKey)}catch{}
 return claimed;
}
