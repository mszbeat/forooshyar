'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { adminApi, adminToken, type Overview } from '@/lib/admin';

export function useOverview() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const load = useCallback(() => {
    if (pending.current || !adminToken.get()) return;
    pending.current = true;
    setBusy(true);
    adminApi
      .overview()
      .then((result) => {
        setData(result);
        setError('');
      })
      .catch((problem) => setError(problem instanceof Error ? problem.message : 'دریافت وضعیت انجام نشد.'))
      .finally(() => {
        pending.current = false;
        setBusy(false);
      });
  }, []);
  useEffect(load, [load]);
  return { data, error, busy, load };
}
export const OverviewContext = createContext<ReturnType<typeof useOverview> | null>(null);
export function usePlatformStatus() {
  const state = useContext(OverviewContext);
  if (!state) throw new Error('AdminShell is required');
  return state;
}
