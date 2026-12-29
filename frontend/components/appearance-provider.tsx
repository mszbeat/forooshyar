'use client';
import { useEffect } from 'react';
import { getAppearance } from '@/lib/appearance';
import {
  activePalette,
  applyAppearance,
  cacheKey,
  collectionOf,
  modeKey,
  type AppearancePalette,
} from '@/lib/appearance-palette';

export type Mode = 'light' | 'dark' | 'system';
const query = '(prefers-color-scheme: dark)';
function syncBrowserColor() {
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--site-bg').trim();
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
    if (bg && meta.content !== bg) meta.content = bg;
  });
}
function resolve(mode: Mode) {
  const root = document.documentElement;
  root.dataset.mode = mode;
  root.dataset.theme = mode === 'system' ? (matchMedia(query).matches ? 'dark' : 'light') : mode;
  syncBrowserColor();
  window.dispatchEvent(new Event('sellora:mode'));
}
export function chooseMode(mode: Mode) {
  try {
    localStorage.setItem(modeKey, mode);
  } catch {}
  resolve(mode);
}
function render(palette: AppearancePalette | null) {
  const cached = applyAppearance(activePalette(collectionOf(palette)));
  syncBrowserColor();
  try {
    localStorage.setItem(cacheKey, JSON.stringify(cached));
  } catch {}
}
export function publishAppearance(palette: AppearancePalette) {
  render(palette);
  window.dispatchEvent(new Event('sellora:appearance'));
}
export function AppearanceProvider() {
  useEffect(() => {
    let active = true,
      revision = 0;
    const device = matchMedia(query);
    function follow() {
      if (document.documentElement.dataset.mode === 'system') resolve('system');
    }
    function load() {
      const request = ++revision;
      void getAppearance()
        .then((p) => {
          if (active && request === revision) render(p);
        })
        .catch(() => {});
    }
    const invalidate = () => {
      ++revision;
    };
    function storage(event: StorageEvent) {
      if (event.key === modeKey || event.key === null) {
        const mode = event.newValue;
        resolve(mode === 'dark' || mode === 'light' ? mode : 'system');
      }
      if (event.key === cacheKey || event.key === null) load();
    }
    follow();
    syncBrowserColor();
    load();
    device.addEventListener('change', follow);
    window.addEventListener('focus', load);
    window.addEventListener('storage', storage);
    window.addEventListener('sellora:appearance', invalidate);
    return () => {
      active = false;
      device.removeEventListener('change', follow);
      window.removeEventListener('focus', load);
      window.removeEventListener('storage', storage);
      window.removeEventListener('sellora:appearance', invalidate);
    };
  }, []);
  return null;
}
