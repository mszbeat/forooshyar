'use client';
import { useEffect } from 'react';
import Link from '@/components/navigation-link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { SupportContactLinks, useSupportContacts } from '@/components/support-contacts';
import { Headset, ArrowLeft, MessageCircle } from '@/components/glyphs';

export default function SupportPage() {
  const {ready,token}=useAuth(),router=useRouter();
  const {contacts,error}=useSupportContacts();
  useEffect(()=>{
    // /support remains the ticket gateway. Explicit contact links should
    // remain accessible even to a signed-in seller.
    if(ready&&token&&new URLSearchParams(location.search).get('contact')!=='1')router.replace('/app/ticket');
  },[ready,token,router]);
  return <section className="workspace-feature public-support support-gateway">
    <div className="card gateway-intro">
      <span className="gateway-icon"><Headset size={34}/></span>
      <h1>پشتیبانی سلورا</h1>
      <p className="muted">برای ثبت درخواست، ارسال پیوست و پیگیری پاسخ‌ها وارد حساب خود شوید. همه گفت‌وگوها تنها در حساب شما نگهداری می‌شوند.</p>
      <Link className="btn btn-primary" href={token?'/app/ticket':'/login?next=%2Fapp%2Fticket'}>{token?'گفت‌وگو با پشتیبانی':'ورود و گفت‌وگو با پشتیبانی'} <ArrowLeft size={18}/></Link>
      <Link href="/#faq" className="btn btn-ghost"><MessageCircle size={17}/> سوالات متداول</Link>
    </div>
    <section className="support-contact-section" aria-label="تماس با ما">
      <h2>تماس با ما</h2>
      <SupportContactLinks contacts={contacts}/>
      {!contacts&&!error&&<p className="muted" role="status">در حال دریافت اطلاعات تماس…</p>}
      {error&&<p className="muted" role="status">دریافت اطلاعات تماس ممکن نشد. از طریق تیکت با ما در ارتباط باشید.</p>}
      {contacts&&!Object.values(contacts).some(Boolean)&&!error&&<p className="muted">برای ارتباط با تیم پشتیبانی، درخواست خود را از طریق تیکت ثبت کنید.</p>}
    </section>
  </section>;
}
