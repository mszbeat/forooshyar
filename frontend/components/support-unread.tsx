'use client';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
  type ReactNode,
} from 'react';
import { useToast } from '@/components/craft-toasts';
import { supportRequest, streamSupport, claimLegacyTickets, type Role, type UnreadTickets } from '@/lib/support';
import { faNum } from '@/lib/format';
const LiveContext = createContext<{
  scope: string | null;
  signal: number;
  online: boolean;
  unread: UnreadTickets;
  refresh: () => void;
  refreshUnread: () => void;
}>({
  scope: null,
  signal: 0,
  online: false,
  unread: { items: [], total: 0 },
  refresh: () => {},
  refreshUnread: () => {},
});
export const useSupportLive = () => useContext(LiveContext);
export function SupportLiveProvider({
  role,
  children,
  accountId,
}: {
  role: Role;
  children: ReactNode;
  accountId?: string;
}) {
  const toast = useToast();
  const [signal, setSignal] = useState(0),
    [online, setOnline] = useState(false),
    [unread, setUnread] = useState<UnreadTickets>({ items: [], total: 0 });
  const fingerprints = useRef<Map<string, string> | null>(null),
    requestVersion = useRef(0);
  const mounted = useRef(true);
  const refreshUnread = useCallback(() => {
    const version = ++requestVersion.current;
    void supportRequest<UnreadTickets>(role, '/unread')
      .then((data) => {
        if (!mounted.current || version !== requestVersion.current) return;
        const prior = fingerprints.current,
          next = new Map(data.items.map((t) => [t.id, t.updatedAt]));
        if (prior && data.items.some((t) => prior.get(t.id) !== t.updatedAt))
          toast.info(role === 'admin' ? 'پیام جدید پشتیبانی' : 'پاسخ جدید پشتیبانی');
        fingerprints.current = next;
        setUnread(data);
      })
      .catch(() => {});
  }, [role, toast]);
  const refresh = useCallback(() => {
    setSignal((s) => s + 1);
    refreshUnread();
  }, [refreshUnread]);
  useEffect(() => {
    mounted.current = true;
    fingerprints.current = null;
    let active = true,
      controller: AbortController | null = null,
      timer: ReturnType<typeof setTimeout> | undefined,
      fallback: ReturnType<typeof setInterval> | undefined,
      delay = 600;
    const stop = () => {
      controller?.abort();
      controller = null;
      clearTimeout(timer);
      clearInterval(fallback);
    };
    const connect = () => {
      if (!active || document.hidden || controller) return;
      const current = new AbortController();
      controller = current;
      // Reconcile on every connect; no missed messages if an event was dropped.
      void streamSupport(role, current.signal, (type) => {
        if (type === 'ready') {
          setOnline(true);
          delay = 600;
          refresh();
        } else if (type === 'support') refresh();
      })
        .catch(() => {})
        .finally(() => {
          if (!active || controller !== current) return;
          controller = null;
          setOnline(false);
          timer = setTimeout(connect, delay);
          delay = Math.min(delay * 2, 12000);
        });
    };
    let first = true;
    const resume = () => {
      stop();
      if (document.hidden) {
        setOnline(false);
        return;
      }
      if (first) refreshUnread();
      else refresh();
      first = false;
      connect();
      fallback = setInterval(refresh, 10000);
    };
    resume();
    if (role === 'seller')
      void claimLegacyTickets().then((claimed) => {
        if (active && claimed) refresh();
      });
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    return () => {
      active = false;
      mounted.current = false;
      stop();
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
      ++requestVersion.current;
    };
  }, [role, refresh, refreshUnread]);
  const value = useMemo(
    () => ({ scope: accountId ? role + '.' + accountId : null, signal, online, unread, refresh, refreshUnread }),
    [accountId, role, signal, online, unread, refresh, refreshUnread],
  );
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}
export function SupportUnread({ role: _role }: { role: Role }) {
  const { unread } = useSupportLive();
  return unread.total > 0 ? (
    <span className="badge b-amber" aria-label={faNum(unread.total) + ' تیکت خوانده نشده'}>
      {faNum(unread.total)}
    </span>
  ) : null;
}
