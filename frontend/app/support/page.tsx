'use client';
import { useEffect,useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { supportRequest,type Contacts } from '@/lib/support';
import { Headset,Mail,Phone,Send,Instagram,Clock,ArrowLeft,MessageCircle } from 'lucide-react';
export default function SupportPage(){
 const {ready,token}=useAuth(),router=useRouter();const [contacts,setContacts]=useState<Contacts|null>(null);
 useEffect(()=>{if(ready&&token)router.replace('/app/ticket')},[ready,token,router]);
 useEffect(()=>{supportRequest<Contacts>('public','/contacts').then(setContacts).catch(()=>{})},[]);
 return <section className="workspace-feature public-support support-gateway"><div className="card gateway-intro"><span className="gateway-icon"><Headset size={34}/></span><h1>پشتیبانی سلورا</h1><p className="muted">برای ثبت درخواست، ارسال پیوست و پیگیری پاسخ‌ها وارد حساب خود شوید. همه گفت‌وگوها تنها در حساب شما نگهداری می‌شوند.</p><Link className="btn btn-primary" href="/login?next=%2Fapp%2Fticket">ورود و گفت‌وگو با پشتیبانی <ArrowLeft size={18}/></Link><Link href="/#faq" className="btn btn-ghost"><MessageCircle size={17}/> سوالات متداول</Link></div>
 <div className="support-contact-grid">
 {contacts?.phone&&<a href={'tel:'+contacts.phone} className="card contact-card"><Phone/><strong>تماس تلفنی</strong><span dir="ltr">{contacts.phone}</span></a>}
 {contacts?.email&&<a href={'mailto:'+contacts.email} className="card contact-card"><Mail/><strong>ایمیل</strong><span dir="ltr">{contacts.email}</span></a>}
 {contacts?.telegram&&<a href={contacts.telegram} target="_blank" rel="noopener noreferrer" className="card contact-card"><Send/><strong>تلگرام</strong></a>}
 {contacts?.instagram&&<a href={contacts.instagram} target="_blank" rel="noopener noreferrer" className="card contact-card"><Instagram/><strong>اینستاگرام</strong></a>}
 {contacts?.hours&&<div className="card contact-card"><Clock/><strong>ساعات پاسخ‌گویی</strong>{contacts.hours}</div>}
 </div></section>
}
