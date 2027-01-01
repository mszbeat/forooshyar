'use client';
import { useEffect, useState } from 'react';
import { Clock, Instagram, Mail, Phone, Send } from '@/components/glyphs';
import { supportRequest, type Contacts } from '@/lib/support';

const eventName = 'sellora:support-contacts';
const updateKey = 'sellora.support-contacts.updated';

// An invalidation signal only: actual contact details always come from the API.
export function notifySupportContacts() {
  window.dispatchEvent(new Event(eventName));
  try { localStorage.setItem(updateKey, String(Date.now())); } catch {}
}

export function useSupportContacts() {
  const [contacts, setContacts] = useState<Contacts | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let current: AbortController | undefined;
    let active = true;
    function load() {
      current?.abort();
      const request = new AbortController();
      current = request;
      supportRequest<Contacts>('public', '/contacts', { signal: request.signal })
        .then(value => {
          if (active && current === request) {
            setContacts(value);
            setError(false);
          }
        })
        .catch(() => {
          if (active && current === request && !request.signal.aborted) setError(true);
        });
    }
    function onStorage(e: StorageEvent) {
      // The second key is the existing preview storage key; keep prior
      // administrator entries and synchronize between preview tabs.
      if (e.key === updateKey || e.key === 'sellora-demo-contacts') load();
    }
    load();
    window.addEventListener('focus', load);
    window.addEventListener(eventName, load);
    window.addEventListener('storage', onStorage);
    return () => {
      active = false;
      current?.abort();
      window.removeEventListener('focus', load);
      window.removeEventListener(eventName, load);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  return { contacts, error };
}

const latinPhone = (value:string) => value.replace(/[۰-۹٠-٩]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.includes(d)?'۰۱۲۳۴۵۶۷۸۹'.indexOf(d):'٠١٢٣٤٥٦٧٨٩'.indexOf(d))).trim();

function safeSocial(value: string, hosts: string[]) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && hosts.includes(url.hostname) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

export function SupportContactLinks({ contacts, compact = false }: { contacts: Contacts | null; compact?: boolean }) {
  if (!contacts) return null;
  const phone = latinPhone(typeof contacts.phone === 'string' ? contacts.phone : '');
  const items = [
    { label: 'تماس تلفنی', value: contacts.phone, href: /^[+\d\s()-]{1,30}$/.test(phone) ? 'tel:'+phone.replace(/\s/g,'') : '', Icon: Phone, dir: 'ltr' as const },
    { label: 'ایمیل', value: contacts.email, href: /^[^\s@?&#]+@[^\s@?&#]+$/.test(contacts.email) ? 'mailto:'+contacts.email : '', Icon: Mail, dir: 'ltr' as const },
    { label: 'تلگرام', value: '', href: safeSocial(contacts.telegram, ['t.me','telegram.me']), Icon: Send, dir: 'rtl' as const },
    { label: 'اینستاگرام', value: '', href: safeSocial(contacts.instagram, ['instagram.com','www.instagram.com']), Icon: Instagram, dir: 'rtl' as const },
    { label: 'ساعات پاسخ‌گویی', value: contacts.hours, href: '', Icon: Clock, dir: 'rtl' as const },
  ].filter(item => item.href || (item.Icon === Clock && item.value));
  if (!items.length) return null;
  if (compact) return <ul className="footer-contact-links">
    {items.map(({label,value,href,Icon,dir}) => <li key={label}>
      {href ? <a href={href} aria-label={label+(value?' '+value:'')} {...(href.startsWith('https:')?{target:'_blank',rel:'noopener noreferrer'}:{})}><Icon size={16}/><span dir={dir}>{value||label}</span></a>
      : <span><Icon size={16}/><span>{value}</span></span>}
    </li>)}
  </ul>;
  return <div className="support-contact-grid">
    {items.map(({label,value,href,Icon,dir}) => {
      const content = <><Icon size={25}/><strong>{label}</strong>{value&&<span dir={dir}>{value}</span>}</>;
      return href ? <a key={label} href={href} {...(href.startsWith('https:')?{target:'_blank',rel:'noopener noreferrer'}:{})} className="card contact-card">{content}</a> : <div key={label} className="card contact-card">{content}</div>;
    })}
  </div>;
}
