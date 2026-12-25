import { API_BASE, tokenStore } from './api';
import { adminToken } from './admin';
export type Contacts={phone:string;email:string;telegram:string;instagram:string;hours:string};
export type Ticket={id:string;subject:string;category:string;status:'OPEN'|'ANSWERED'|'CLOSED';userUnread:boolean;adminUnread:boolean;createdAt:string;updatedAt:string;owner?:{email:string}|null;messages?:Message[];token?:string};
export type Message={id:string;sender:'USER'|'ADMIN';body:string;fileName?:string;createdAt:string};
export type TicketList={items:Ticket[];total:number;unread:number;page:number};
export type Role='admin'|'seller'|'guest';
export const categories:Record<string,string>={technical:'مشکل فنی',billing:'اشتراک و پرداخت',order:'سفارش',account:'حساب کاربری',other:'سایر'};
export const statuses={OPEN:'باز',ANSWERED:'پاسخ داده شده',CLOSED:'بسته'};
export const supportPath=(role:Role)=>role==='guest'?'/support':'/'+role+'/support';
export async function supportRequest<T>(role:Role,path:string,options:{method?:string;body?:FormData|Record<string,unknown>;key?:string;blob?:boolean}={}):Promise<T>{
 const token=role==='admin'?adminToken.get():role==='seller'?tokenStore.get():null;
 const form=options.body instanceof FormData;
 const response=await fetch(API_BASE+supportPath(role)+path,{method:options.method??'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(options.key?{'X-Ticket-Access':options.key}:{}),...(options.body&&!form?{'Content-Type':'application/json'}:{})},body:options.body?(form?options.body as FormData:JSON.stringify(options.body)):undefined,cache:'no-store'});
 if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(typeof data.message==='string'?data.message:'ارتباط با پشتیبانی برقرار نشد.');}
 return (options.blob?response.blob():response.json()) as Promise<T>;
}
