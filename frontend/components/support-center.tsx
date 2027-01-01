'use client';
import { useState, useEffect, useCallback, useRef, type FormEvent } from 'react';
import { useDraft } from '@/lib/use-draft';
import { notifySupportContacts } from '@/components/support-contacts';
import { useToast } from '@/components/craft-toasts';
import { CraftFileUpload } from '@/components/craft-file-upload';
import { Modal, Spinner, SkeletonRows } from '@/components/ui';
import {
  supportRequest,
  categories,
  statuses,
  type Role,
  type Ticket,
  type TicketList,
  type Message,
  type Contacts,
} from '@/lib/support';
import { useSupportLive } from '@/components/support-unread';
import { faNum } from '@/lib/format';
import {
  MessageCircle,
  Plus,
  Search,
  Send,
  Paperclip,
  ArrowRight,
  Inbox,
  Settings,
  Headset,
  FileText,
  Check,
  Clock,
} from '@/components/glyphs';
const emptyContacts: Contacts = { phone: '', email: '', telegram: '', instagram: '', hours: '' };
const timestamp = (s: string) => new Date(s).toLocaleString('fa-IR', { dateStyle: 'short', timeStyle: 'short' });
const statusClass = (s: Ticket['status']) => (s === 'OPEN' ? 'b-amber' : s === 'ANSWERED' ? 'b-green' : 'b-gray');
export function SupportCenter({ role }: { role: Role }) {
  const toast = useToast(),
    live = useSupportLive();
  const { refresh, refreshUnread } = live;
  const [list, setList] = useState<TicketList | null>(null),
    [detail, setDetail] = useState<Ticket | null>(null),
    [selected, setSelected] = useState<string | null>(null),
    [error, setError] = useState(''),
    [detailError, setDetailError] = useState(''),
    [query, setQuery] = useState(''),
    [status, setStatus] = useState(''),
    [category, setCategory] = useState(''),
    [page, setPage] = useState(1),
    [create, setCreate] = useState(false),
    [busy, setBusy] = useState(false),
    [file, setFile] = useState<File | null>(null),
    [replyFile, setReplyFile] = useState<File | null>(null),
    [contacts, setContacts] = useState<Contacts>(emptyContacts),
    [contactsModal, setContactsModal] = useState(false),
    [contactsLoaded, setContactsLoaded] = useState(false),
    [legacy, setLegacy] = useState<number | null>(null);
  const [draft, setDraft] = useDraft(live.scope, 'ticket.' + selected);
  const [subject, setSubject] = useDraft(live.scope, 'new.subject');
  const [body, setBody] = useDraft(live.scope, 'new.body');
  const [topic, setTopic] = useDraft(live.scope, 'new.category');
  const [pendingStatus, setPendingStatus] = useState<{ id: string; value: Ticket['status'] } | null>(null);
  const [receipt, setReceipt] = useState('');
  const [sendingTo, setSendingTo] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const messages = useRef<HTMLDivElement>(null),
    listVersion = useRef(0),
    detailVersion = useRef(0),
    selection = useRef<string | null>(null),
    nearBottom = useRef(true);
  const select = useCallback((id: string | null) => {
    if (id === selection.current) return;
    selection.current = id;
    ++detailVersion.current;
    setSelected(id);
    setDetail(null);
    setDetailError('');
    setReplyFile(null);
    setReceipt('');
    nearBottom.current = true;
  }, []);
  useEffect(() => {
    const apply = () => {
      const id = new URLSearchParams(location.search).get('ticket');
      if (id) select(id);
    };
    const open = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (typeof id === 'string') select(id);
    };
    apply();
    window.addEventListener('popstate', apply);
    window.addEventListener('sellora:open-ticket', open);
    return () => {
      window.removeEventListener('popstate', apply);
      window.removeEventListener('sellora:open-ticket', open);
    };
  }, [select]);
  useEffect(() => {
    if (role === 'admin') {
      supportRequest<Contacts>('admin', '/contacts')
        .then((x) => {
          setContacts(x);
          setContactsLoaded(true);
        })
        .catch(() => {});
    }
  }, [role]);
  useEffect(() => {
    if (role === 'admin')
      supportRequest<{ total: number }>('admin', '/legacy-count')
        .then((x) => setLegacy(x.total))
        .catch(() => {});
  }, [role, live.signal]);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      const version = ++listVersion.current;
      try {
        const data = await supportRequest<TicketList>(
          role,
          '/tickets?' + new URLSearchParams({ q: query, status, category, page: String(page) }),
          { signal },
        );
        if (version === listVersion.current) {
          setList(data);
          setError('');
        }
      } catch (e) {
        if (version === listVersion.current) setError((e as Error).message);
      }
    },
    [role, query, status, category, page],
  );
  const previousQuery = useRef('');
  useEffect(() => {
    const controller = new AbortController();
    const typing = previousQuery.current !== query && !!query;
    previousQuery.current = query;
    const t = setTimeout(() => void load(controller.signal), typing ? 140 : 0);
    return () => {
      clearTimeout(t);
      ++listVersion.current;
      controller.abort();
    };
  }, [load, live.signal, query]);
  const loadDetail = useCallback(
    async (id: string) => {
      const version = ++detailVersion.current;
      try {
        const data = await supportRequest<Ticket>(role, '/tickets/' + id);
        if (version !== detailVersion.current || selection.current !== id) return;
        setDetail(data);
        setDetailError('');
        setList((old) =>
          old
            ? {
                ...old,
                items: old.items.map((t) =>
                  t.id === id
                    ? {
                        ...t,
                        adminUnread: data.adminUnread,
                        userUnread: data.userUnread,
                        status: data.status,
                        updatedAt: data.updatedAt,
                      }
                    : t,
                ),
              }
            : old,
        );
        if (role === 'admin' ? data.adminUnread === false : data.userUnread === false) refreshUnread();
      } catch (e) {
        if (version === detailVersion.current && selection.current === id) setDetailError((e as Error).message);
      }
    },
    [role, refreshUnread],
  );
  useEffect(() => {
    if (!selected || document.hidden) return;
    void loadDetail(selected);
    return () => {
      ++detailVersion.current;
    };
  }, [selected, live.signal, loadDetail]);
  useEffect(() => {
    if (nearBottom.current && messages.current) messages.current.scrollTop = messages.current.scrollHeight;
  }, [detail?.id, detail?.messages?.length, sendingTo]);
  function validFile(f: File) {
    if (f.size > 2 * 1024 * 1024 || !['image/png', 'image/jpeg', 'application/pdf'].includes(f.type)) {
      toast.error('فایل نامعتبر', 'فقط PNG، JPEG یا PDF تا ۲ مگابایت');
      return false;
    }
    return true;
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const data = new FormData(e.currentTarget);
      if (file) data.set('file', file);
      const result = await supportRequest<Ticket>(role, '/tickets', { method: 'POST', body: data });
      setSubject('');
      setBody('');
      setTopic('');
      setCreate(false);
      setFile(null);
      setPage(1);
      setQuery('');
      setStatus('');
      setCategory('');
      select(result.id);
      setReceipt(result.id);
      toast.success('تیکت ثبت شد');
      refresh();
    } catch (e) {
      toast.error('ثبت تیکت انجام نشد', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function reply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!detail || busy || !draft.trim()) return;
    const id = detail.id;
    setBusy(true);
    setSendingTo(id);
    nearBottom.current = true;
    try {
      const data = new FormData();
      data.set('message', draft);
      if (replyFile) data.set('file', replyFile);
      const sent = await supportRequest<Message>(role, '/tickets/' + id + '/reply', {
        method: 'POST',
        body: data,
      });
      setDraft('');
      if (selection.current === id) {
        setReplyFile(null);
        setDetail((old) =>
          old?.id === id && sent?.id && !old.messages?.some((m) => m.id === sent.id)
            ? { ...old, messages: [...(old.messages || []), sent] }
            : old,
        );
      }
      refresh();
    } catch (e) {
      toast.error('ارسال ناموفق', (e as Error).message);
    } finally {
      setBusy(false);
      setSendingTo(null);
    }
  }
  async function download(id: string, mid: string, name: string) {
    setDownloading(mid);
    try {
      const blob = await supportRequest<Blob>(role, '/tickets/' + id + '/file/' + mid, { blob: true });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      toast.error('دریافت فایل ناموفق', (e as Error).message);
    } finally {
      setDownloading(null);
    }
  }
  async function changeStatus(value: Ticket['status']) {
    if (!detail || busy) return;
    const id = detail.id;
    setPendingStatus({ id, value });
    setBusy(true);
    try {
      await supportRequest(role, '/tickets/' + id + '/status', { method: 'PATCH', body: { status: value } });
      setDetail((old) => (old?.id === id ? { ...old, status: value } : old));
      refresh();
      toast.success('وضعیت تغییر کرد');
    } catch (e) {
      toast.error('تغییر وضعیت ذخیره نشد', (e as Error).message);
    } finally {
      setPendingStatus(null);
      setBusy(false);
    }
  }
  async function saveContacts(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const saved = await supportRequest<Contacts>('admin', '/contacts', { method: 'PATCH', body: contacts });
      setContacts(saved);
      notifySupportContacts();
      toast.success('اطلاعات تماس ذخیره شد');
      setContactsModal(false);
    } catch (e) {
      toast.error('خطا', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const attachment = (value: File | null, set: (f: File | null) => void) => (
    <details className="support-attachment" open={value ? true : undefined}>
      <summary>
        <Paperclip size={15} /> {value ? 'پیوست انتخاب شده' : 'افزودن پیوست'}
      </summary>
      <CraftFileUpload
        file={value}
        accept=".png,.jpg,.jpeg,.pdf"
        formats={['PNG', 'JPG', 'PDF']}
        hint="حداکثر ۲ مگابایت"
        busy={busy}
        completed={false}
        onSelect={(f) => {
          if (validFile(f)) set(f);
        }}
        onClear={() => set(null)}
      />
    </details>
  );
  return (
    <section className="workspace-feature support-center">
      <div className="row-between feature-head">
        <div>
          <span className="feature-kicker">
            <Headset size={17} /> {role === 'admin' ? 'مدیریت پشتیبانی' : 'مرکز پشتیبانی سلورا'}
          </span>
          <h1>{role === 'admin' ? 'صندوق تیکت‌ها' : 'گفت‌وگو با پشتیبانی'}</h1>
          <p className="muted">
            {role === 'admin'
              ? 'درخواست‌ها را بررسی کنید و به کاربران پاسخ دهید.'
              : 'درخواست‌ها و پاسخ‌های تیم سلورا در یک جا.'}
          </p>
        </div>
        <div className="row support-head-actions">
          {role === 'admin' ? (
            <button className="btn btn-outline" onClick={() => setContactsModal(true)} disabled={!contactsLoaded}>
              <Settings size={17} /> اطلاعات تماس
            </button>
          ) : (
            <button
              className="btn btn-primary"
              onClick={() => {
                setFile(null);
                setCreate(true);
              }}
            >
              <Plus size={18} /> تیکت جدید
            </button>
          )}
        </div>
      </div>
      {role === 'admin' && legacy !== null && legacy > 0 && (
        <div className="support-legacy-note">
          <Clock size={17} /> {faNum(legacy)} تیکت قدیمی بدون حساب تأییدشده؛ این درخواست‌ها حفظ شده‌اند و فقط برای
          ادمین قابل مشاهده‌اند.
        </div>
      )}
      <div className={'support-workspace ticket-chat' + (selected ? ' has-selection' : '')}>
        <div className="card support-list">
          <div className="feature-list-head">
            <strong>{role === 'admin' ? 'درخواست‌ها' : 'تیکت‌های من'}</strong>
            {live.unread.total > 0 && <span className="badge b-amber">{faNum(live.unread.total)} جدید</span>}
          </div>
          <div className="support-filters">
            <label className="input-icon">
              <Search size={16} />
              <input
                className="input"
                aria-label="جست‌وجوی عنوان"
                placeholder="جست‌وجو در تیکت‌ها"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
              />
            </label>
            <div className="ticket-filter-row">
              <select
                className="select"
                aria-label="فیلتر وضعیت"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">همه وضعیت‌ها</option>
                {Object.entries(statuses).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
              <select
                className="select"
                aria-label="فیلتر دسته‌بندی"
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">همه دسته‌ها</option>
                {Object.entries(categories).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="ticket-list-scroll">
            {error ? (
              <div className="feature-empty" role="alert">
                {error}
                <button className="btn btn-outline" onClick={() => load()}>
                  تلاش مجدد
                </button>
              </div>
            ) : !list ? (
              <div role="status" aria-label="در حال دریافت تیکت‌ها">
                <SkeletonRows rows={4} />
              </div>
            ) : !list.items.length ? (
              <div className="feature-empty">
                <Inbox size={30} /> تیکتی برای نمایش وجود ندارد.
              </div>
            ) : (
              list.items.map((t) => (
                <button
                  type="button"
                  className={'support-ticket' + (selected === t.id ? ' selected' : '')}
                  key={t.id}
                  onClick={() => select(t.id)}
                  aria-pressed={selected === t.id}
                >
                  <div className="ticket-row-icon">
                    <MessageCircle size={18} />
                  </div>
                  <div className="ticket-row-content">
                    <div className="row-between">
                      <strong>{t.subject}</strong>
                      {(role === 'admin' ? t.adminUnread : t.userUnread) && (
                        <i className="unread-dot" aria-label="خوانده نشده" />
                      )}
                    </div>
                    <span className="small muted">
                      {categories[t.category]} · {timestamp(t.updatedAt)}
                      {role === 'admin' ? (t.owner?.email ? ' · ' + t.owner.email : ' · بدون حساب') : ''}
                    </span>
                    <span className={'badge ' + statusClass(t.status)}>{statuses[t.status]}</span>
                  </div>
                </button>
              ))
            )}
          </div>
          {list && list.total > 20 && (
            <div className="row-between support-pagination">
              <button className="btn btn-ghost" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
                قبلی
              </button>
              <span>
                {faNum(page)} / {faNum(Math.ceil(list.total / 20))}
              </span>
              <button
                className="btn btn-ghost"
                disabled={page * 20 >= list.total}
                onClick={() => setPage((p) => p + 1)}
              >
                بعدی
              </button>
            </div>
          )}
        </div>
        <div className="card support-detail">
          <div className="feature-list-head ticket-chat-head">
            <div className="row">
              <button
                className="btn btn-ghost btn-icon ticket-back"
                aria-label="بازگشت به تیکت‌ها"
                onClick={() => select(null)}
              >
                <ArrowRight size={19} />
              </button>
              <span className="chat-avatar">
                <Headset size={19} />
              </span>
              <div>
                <h2>{detail?.subject ?? 'گفت‌وگوی پشتیبانی'}</h2>
                <p className="small muted ticket-connection">
                  <i className={live.online ? 'connected' : ''} />
                  {live.online ? 'اتصال زنده' : 'همگام‌سازی خودکار'}
                  {detail ? ' · ' + categories[detail.category] : ''}
                </p>
              </div>
            </div>
            {detail &&
              (role === 'admin' ? (
                <select
                  className="select"
                  aria-label="تغییر وضعیت"
                  disabled={busy}
                  aria-busy={pendingStatus?.id === detail.id}
                  value={pendingStatus?.id === detail.id ? pendingStatus.value : detail.status}
                  onChange={(e) => changeStatus(e.target.value as Ticket['status'])}
                >
                  {Object.entries(statuses).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              ) : (
                <span className={'badge ' + statusClass(detail.status)}>{statuses[detail.status]}</span>
              ))}
          </div>
          {detailError ? (
            <div className="feature-empty" role="alert">
              {detailError}
              <button className="btn btn-outline" onClick={() => selected && loadDetail(selected)}>
                تلاش مجدد
              </button>
            </div>
          ) : !detail ? (
            <div className="feature-empty chat-empty">
              {selected ? (
                <SkeletonRows rows={3} />
              ) : (
                <>
                  <span className="chat-empty-icon">
                    <MessageCircle size={40} />
                  </span>
                  <strong>گفت‌وگوی شما از اینجا شروع می‌شود</strong>
                  <p className="muted">یک تیکت را انتخاب کنید.</p>
                  {role === 'seller' && (
                    <button className="btn btn-soft" onClick={() => setCreate(true)}>
                      <Plus size={16} /> {subject || body ? 'ادامه پیش‌نویس' : 'ثبت تیکت'}
                    </button>
                  )}
                </>
              )}
            </div>
          ) : (
            <>
              <div
                ref={messages}
                className="support-messages"
                role="log"
                aria-label="پیام‌های تیکت"
                onScroll={(e) => {
                  const el = e.currentTarget;
                  nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 100;
                }}
              >
                {receipt === detail.id && (
                  <div className="ux-complete" role="status">
                    <Check size={18} />
                    تیکت ثبت شد. پاسخ پشتیبانی همین‌جا نمایش داده می‌شود.
                  </div>
                )}
                <div className="chat-date">
                  {new Date(detail.createdAt).toLocaleDateString('fa-IR', { dateStyle: 'long' })}
                </div>
                {detail.messages?.map((m, index) => {
                  const own = role === 'admin' ? m.sender === 'ADMIN' : m.sender === 'USER';
                  const newDay =
                    index > 0 &&
                    new Date(m.createdAt).toDateString() !==
                      new Date(detail.messages![index - 1].createdAt).toDateString();
                  return (
                    <div key={m.id} className="chat-message-group">
                      {newDay && (
                        <div className="chat-date">
                          {new Date(m.createdAt).toLocaleDateString('fa-IR', { dateStyle: 'long' })}
                        </div>
                      )}
                      <div className={'chat-line ' + (own ? 'own' : 'other')}>
                        <div className="support-message">
                          <strong className="chat-sender">
                            {own ? 'شما' : m.sender === 'ADMIN' ? 'تیم پشتیبانی' : 'درخواست‌کننده'}
                          </strong>
                          <p>{m.body}</p>
                          {m.fileName && (
                            <button
                              className="btn btn-outline btn-sm chat-file"
                              disabled={!!downloading}
                              onClick={() => download(detail.id, m.id, m.fileName!)}
                            >
                              {downloading === m.id ? <Spinner /> : <FileText size={16} />} دریافت پیوست
                            </button>
                          )}
                          <span className="chat-time">
                            {new Date(m.createdAt).toLocaleTimeString('fa-IR', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                            {own && <Check size={14} aria-label="ارسال شده" />}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {sendingTo === detail.id && (
                  <div className="chat-sending" role="status">
                    <Spinner size={15} /> در حال ارسال…
                  </div>
                )}
              </div>
              {detail.status === 'CLOSED' ? (
                <div className="ticket-closed">
                  <Inbox size={17} /> این گفت‌وگو بسته شده است.
                </div>
              ) : (
                <form className="support-reply" onSubmit={reply}>
                  <div className="chat-compose">
                    <textarea
                      className="input"
                      name="message"
                      aria-label="پیام"
                      disabled={sendingTo === detail.id}
                      rows={2}
                      maxLength={4000}
                      required
                      placeholder="پیام خود را بنویسید…"
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          e.currentTarget.form?.requestSubmit();
                        }
                      }}
                    />
                    <button
                      className="btn btn-primary chat-send"
                      disabled={busy || !draft.trim()}
                      type="submit"
                      aria-busy={sendingTo === detail.id}
                      aria-label="ارسال پیام"
                    >
                      {sendingTo === detail.id ? <Spinner size={18} /> : <Send size={20} />}
                    </button>
                  </div>
                  {attachment(replyFile, setReplyFile)}
                </form>
              )}
            </>
          )}
        </div>
      </div>
      <Modal
        open={create}
        onClose={() => !busy && setCreate(false)}
        title="ثبت تیکت جدید"
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setCreate(false)} disabled={busy}>
              انصراف
            </button>
            <button className="btn btn-primary" disabled={busy} type="submit" form="new-ticket">
              {busy ? 'در حال ارسال…' : 'ثبت تیکت'}
            </button>
          </>
        }
      >
        <form id="new-ticket" className="feature-form" onSubmit={submit}>
          <label>
            عنوان
            <input
              name="subject"
              readOnly={busy}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              required
              maxLength={140}
              className="input"
              placeholder="موضوع درخواست"
            />
          </label>
          <label>
            دسته‌بندی
            <select
              className="select"
              name="category"
              value={topic || 'technical'}
              onChange={(e) => setTopic(e.target.value)}
            >
              {Object.entries(categories).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            پیام
            <textarea
              name="message"
              className="input"
              readOnly={busy}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={5}
              maxLength={4000}
              required
            />
          </label>
          {attachment(file, setFile)}
        </form>
      </Modal>
      <Modal
        open={contactsModal}
        onClose={() => setContactsModal(false)}
        title="تنظیم اطلاعات تماس پشتیبانی"
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setContactsModal(false)}>
              انصراف
            </button>
            <button className="btn btn-primary" form="support-contacts" type="submit" disabled={busy}>
              {busy ? <Spinner /> : null} ذخیره
            </button>
          </>
        }
      >
        <form id="support-contacts" className="feature-form" onSubmit={saveContacts}>
          <p className="muted small">اطلاعات تکمیل‌شده در فوتر صفحه اصلی و صفحه تماس با ما منتشر می‌شوند.</p>
          {(
            [
              ['phone', 'شماره تماس', 'tel'],
              ['email', 'ایمیل', 'email'],
              ['telegram', 'لینک تلگرام', 'url'],
              ['instagram', 'لینک اینستاگرام', 'url'],
              ['hours', 'ساعات پاسخ‌گویی', 'text'],
            ] as const
          ).map(([key, label, type]) => (
            <label key={key}>
              {label}
              <input
                className="input"
                dir={key === 'hours' ? 'rtl' : 'ltr'}
                type={type}
                value={contacts[key]}
                onChange={(e) => setContacts((c) => ({ ...c, [key]: e.target.value }))}
              />
            </label>
          ))}
        </form>
      </Modal>
    </section>
  );
}
