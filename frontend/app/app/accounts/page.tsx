'use client';

import { useEffect, useRef, useState } from 'react';
import { api, type ChannelConnection } from '@/lib/api';
import { PageHeader, SkeletonBlock } from '@/components/ui';
import { TelegramConnect } from '@/components/telegram-connect';
import { ChannelConnect } from '@/components/channel-connect';
import { InstagramConnect } from '@/components/instagram-connect';
import { PlatformIcon } from '@/components/platform-icon';
import { IconCheckCircle, IconChevronDown, IconX } from '@/components/icons';
import { relativeTime } from '@/lib/format';

type Platform = 'INSTAGRAM' | 'TELEGRAM' | 'BALE' | 'RUBIKA';

const PLATFORMS: { id: Platform; name: string; desc: string }[] = [
  { id: 'INSTAGRAM', name: 'اینستاگرام', desc: 'دایرکت و کامنت' },
  { id: 'TELEGRAM', name: 'تلگرام', desc: 'بات فروشگاه' },
  { id: 'BALE', name: 'بله', desc: 'بات پیام‌رسان' },
  { id: 'RUBIKA', name: 'روبیکا', desc: 'بات پیام‌رسان' },
];

function statusChip(status: string): { label: string; cls: string } {
  if (status === 'ACTIVE' || status === 'CONNECTED') return { label: 'متصل', cls: 'b-green' };
  if (status === 'RECONNECT_NEEDED' || status === 'EXPIRED') return { label: 'نیاز به اتصال مجدد', cls: 'b-amber' };
  if (status === 'ERROR') return { label: 'خطا', cls: 'b-red' };
  if (status === 'DISABLED' || status === 'DISCONNECTED') return { label: 'قطع شده', cls: 'b-gray' };
  return { label: status, cls: 'b-gray' };
}

/**
 * اکانت‌ها — روی هر پلتفرم کلیک کنید تا مودال اتصال/پیکربندی باز شود؛
 * بعد از اتصال، کارت حساب در همین صفحه اضافه می‌شود و با کلیک روی کارت،
 * همان مودال در حالت ویرایش باز می‌شود. بله و روبیکا مودال‌های جدا دارند.
 */
type ConnectedCard = {
  id: string;
  platform: Platform;
  displayName: string;
  username: string;
  status: string;
  lastSeenAt: string | null;
};

export default function AccountsPage() {
  const [channels, setChannels] = useState<ChannelConnection[] | null>(null);
  const [extraCards, setExtraCards] = useState<ConnectedCard[]>([]);
  const [openPlatform, setOpenPlatform] = useState<Platform | null>(null);
  const [expandedAccount, setExpandedAccount] = useState<string | null>(null);
  const connectedRef=useRef<HTMLElement>(null);
  useEffect(()=>{if(openPlatform)connectedRef.current?.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})},[openPlatform]);

  const load = () => {
    api.channels().then(setChannels).catch(() => setChannels([]));
    // اینستاگرام و تلگرام در جدول Channel ذخیره می‌شوند، نه ChannelConnection؛
    // وضعیتشان را جدا می‌خوانیم تا در «حساب‌های متصل» هم دیده شوند.
    const cards: ConnectedCard[] = [];
    api.instagramStatus().then(status => {
      if (status.accountLinked && status.account) {
        cards.push({
          id: `ig:${status.account.id}`,
          platform: 'INSTAGRAM',
          displayName: status.account.username,
          username: status.account.username,
          status: status.account.active ? 'CONNECTED' : 'EXPIRED',
          lastSeenAt: status.stats.lastEventAt,
        });
      }
      setExtraCards([...cards]);
    }).catch(() => { /* ignore */ });
    api.telegramStatus().then(status => {
      if (status.active) {
        cards.push({
          id: 'tg:bot',
          platform: 'TELEGRAM',
          displayName: status.botUsername ? `@${status.botUsername}` : 'بات فروشگاه',
          username: status.botUsername,
          status: 'CONNECTED',
          lastSeenAt: null,
        });
      }
      setExtraCards([...cards]);
    }).catch(() => { /* ignore */ });
  };
  useEffect(() => { void load(); }, []);

  const connected: ConnectedCard[] = [
    ...(channels ?? [])
      .filter(c => c.status === 'ACTIVE' || c.status === 'CONNECTED')
      .map(c => ({
        id: c.id,
        platform: c.platform,
        displayName: c.displayName || '',
        username: c.username,
        status: c.status,
        lastSeenAt: c.lastSeenAt,
      })),
    ...extraCards,
  ];
  const platformName = (id: Platform) => PLATFORMS.find(p => p.id === id)?.name ?? id;

  return (
    <div className="stack accounts-workspace">
      <PageHeader
        eyebrow="اتصال"
        title="کانال‌های فروش"
        description="برای دریافت پیام و سفارش، حساب فروشگاه را به یکی از این کانال‌ها وصل کنید."
      />

      <section className="card narrow-workspace">
        <div className="card-body">
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
            {PLATFORMS.map(platform => (
              <button
                key={platform.id}
                type="button"
                className="platform-tile"
                onClick={() => {setExpandedAccount(null);setOpenPlatform(old=>old===platform.id?null:platform.id)}}
                aria-expanded={openPlatform===platform.id} aria-controls="connected-accounts"
                style={{ textAlign: 'center', cursor: 'pointer', font: 'inherit' }}
                aria-label={`اتصال ${platform.name}`}
              >
                <PlatformIcon platform={platform.id} size={40} />
                <strong>{platform.name}</strong>
                <span>{platform.desc}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section ref={connectedRef} id="connected-accounts" className="card narrow-workspace">
          <div className="card-head">
            <div className="card-title">حساب‌های متصل</div>
            <div className="card-desc">روی هر کارت بزنید تا تنظیماتش را ببینید و ویرایش کنید.</div>
          </div>
          <div className="card-body" style={{ display: 'grid', gap: 10 }}>
            {channels===null&&<SkeletonBlock height={100}/>}
            {channels!==null&&connected.length===0&&!openPlatform&&<p className="muted small">هنوز هیچ حسابی وصل نشده است. برای اتصال، یک کانال را انتخاب کنید.</p>}
            {openPlatform&&<div className="account-inline-config" key={openPlatform}><div className="row-between"><div className="row"><PlatformIcon platform={openPlatform} size={32}/><strong>پیکربندی {platformName(openPlatform)}</strong></div><button type="button" className="btn btn-ghost btn-icon" onClick={()=>setOpenPlatform(null)} aria-label="بستن تنظیمات"><IconX size={16}/></button></div><div className="account-inline-content">
            {openPlatform==='INSTAGRAM'&&<InstagramConnect onChanged={load}/>}
            {openPlatform==='TELEGRAM'&&<TelegramConnect onChanged={load}/>}
            {(openPlatform==='BALE'||openPlatform==='RUBIKA')&&<ChannelConnect platform={openPlatform} onChanged={load}/>}
            </div></div>}
            {connected.map((channel, index) => {
              const chip = statusChip(channel.status);
              const expanded = expandedAccount === channel.id;
              return (
                <div key={channel.id} className="account-accordion">
                  <button
                    type="button"
                    className={`account-card account-card-clickable${expanded ? ' expanded' : ''}`}
                    style={{ animationDelay: `${index * 0.08}s`, textAlign: 'start', font: 'inherit', cursor: 'pointer', width: '100%' }}
                    onClick={() => {setOpenPlatform(null);setExpandedAccount(expanded ? null : channel.id)}}
                    aria-expanded={expanded}
                    aria-controls={`account-details-${channel.id}`}
                    aria-label={`${expanded ? 'بستن' : 'نمایش'} جزئیات ${channel.displayName || platformName(channel.platform)}`}
                  >
                    <PlatformIcon platform={channel.platform} size={40} />
                    <span style={{ minWidth: 0, flex: 1 }}>
                      <strong style={{ display: 'block' }}>{channel.displayName || platformName(channel.platform)}</strong>
                      <span className="small muted">
                        {platformName(channel.platform)}
                        {channel.username ? ` · @${channel.username}` : ''}
                        {channel.lastSeenAt ? ` · آخرین فعالیت ${relativeTime(channel.lastSeenAt)}` : ''}
                      </span>
                    </span>
                    <span className={`badge ${chip.cls}`}><span className="dot" />{chip.label}</span>
                    <IconChevronDown size={16} className={`account-accordion-chevron${expanded ? ' open' : ''}`} />
                  </button>
                  {expanded && (
                    <div id={`account-details-${channel.id}`} className="account-accordion-details">
                      {channel.platform === 'INSTAGRAM' && <InstagramConnect onChanged={load} />}
                      {channel.platform === 'TELEGRAM' && <TelegramConnect onChanged={load} />}
                      {(channel.platform === 'BALE' || channel.platform === 'RUBIKA') && <ChannelConnect platform={channel.platform} onChanged={load} />}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
    </div>
  );
}
