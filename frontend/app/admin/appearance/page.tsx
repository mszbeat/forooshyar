'use client';
import { useEffect, useState } from 'react';
import {
  Check,
  Crown,
  Palette,
  RotateCcw,
  Save,
  ArrowUpRight,
  MessageCircle,
  Package,
  Bell,
  Copy,
  Sun,
  Moon,
} from '@/components/glyphs';
import { useToast } from '@/components/craft-toasts';
import { getAppearance, saveAppearance } from '@/lib/appearance';
import { publishAppearance } from '@/components/appearance-provider';
import {
  activePalette,
  collectionOf,
  defaults,
  names,
  presetKeys,
  labels,
  colorKeys,
  colorIssue,
  isHex,
  onColor,
  type Collection,
  type Pair,
  type PaletteMode,
  type ThemeColors,
} from '@/lib/appearance-palette';

const modes = { light: 'روشن', dark: 'دارک' };
function firstProblem(draft: Collection) {
  for (const key of presetKeys)
    for (const mode of ['light', 'dark'] as const) {
      const issue = colorIssue(draft.presets[key][mode]);
      if (issue) return { key, mode, issue };
    }
}

export default function AppearancePage() {
  const [draft, setDraft] = useState<Collection>(defaults);
  const [saved, setSaved] = useState<Collection>(defaults);
  const [legacy, setLegacy] = useState<Pair | null>(null);
  const [mode, setMode] = useState<PaletteMode>('light');
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();
  async function load() {
    setLoading(true);
    setError('');
    try {
      const p = await getAppearance(true);
      const config = collectionOf(p);
      setLegacy(p && !p.selected ? p : null);
      setSaved(config);
      setDraft(config);
      setLoaded(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const selected = draft.selected;
  const current = draft.presets[selected][mode];
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const problem = firstProblem(draft);
  const initial = defaults.presets[selected][mode];
  const sample = { ...current };
  for (const k of colorKeys) if (!isHex(sample[k])) sample[k] = initial[k];
  function update(changes: Partial<ThemeColors>) {
    const pair = { ...draft.presets[selected], [mode]: { ...current, ...changes } };
    setDraft({ ...draft, presets: { ...draft.presets, [selected]: pair } });
  }
  async function copySaved() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(legacy ?? activePalette(saved), null, 2));
      toast.success('پالت ذخیره‌شده کپی شد');
    } catch {
      toast.error('کپی انجام نشد');
    }
  }
  async function save() {
    if (!loaded || !dirty || busy || problem) return;
    setBusy(true);
    setError('');
    try {
      const p = await saveAppearance(activePalette(draft));
      const config = collectionOf(p);
      setSaved(config);
      setDraft(config);
      setLegacy(null);
      publishAppearance(p);
      toast.success('ظاهر سایت ذخیره شد', names[config.selected] + ' برای سایت فعال شد.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="appearance-workspace">
      <header className="appearance-heading">
        <div>
          <h2>رنگ‌بندی سایت</h2>
          <p className="muted">پالت را برای کل سایت انتخاب کنید. حالت روشن یا دارک به انتخاب هر کاربر است.</p>
        </div>
        <button className="btn btn-outline" disabled={!loaded || busy} onClick={copySaved}>
          <Copy size={16} /> کپی پالت ذخیره‌شده
        </button>
      </header>
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
          <button className="btn btn-ghost" onClick={loaded ? save : load} disabled={loading || busy}>
            تلاش مجدد
          </button>
        </div>
      )}
      {loading ? (
        <div className="card feature-empty" role="status">
          در حال دریافت رنگ‌ها…
        </div>
      ) : (
        loaded && (
          <>
            <div className="palette-options" role="group" aria-label="انتخاب پالت سایت">
              {presetKeys.map((k) => (
                <button
                  key={k}
                  type="button"
                  disabled={busy}
                  aria-pressed={selected === k}
                  onClick={() => setDraft({ ...draft, selected: k })}
                >
                  <span className="swatch-pair" aria-hidden="true">
                    {(['light', 'dark'] as const).map((m) => {
                      const v = draft.presets[k][m].primary;
                      return (
                        <i
                          key={m}
                          style={{ backgroundColor: isHex(v) ? v : defaults.presets[k][m].primary }}
                        />
                      );
                    })}
                  </span>
                  {names[k]}
                  {selected === k && <Check size={16} />}
                </button>
              ))}
            </div>
            <div className="appearance-grid">
              <section className="card appearance-editor">
                <div className="appearance-panel-title">
                  <h3>ویرایش رنگ‌ها</h3>
                  <div className="mode-tabs" role="group" aria-label="نسخهٔ پالت">
                    {(['light', 'dark'] as const).map((m) => (
                      <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
                        {m === 'light' ? <Sun size={16} /> : <Moon size={16} />}
                        {modes[m]}
                      </button>
                    ))}
                  </div>
                </div>
                {colorKeys.map((k) => (
                  <div key={k} className="appearance-color">
                    <div>
                      <strong>{labels[k][0]}</strong>
                      <small>{labels[k][1]}</small>
                    </div>
                    <span className="appearance-color-value" dir="ltr">
                      <input
                        className="appearance-hex"
                        dir="ltr"
                        spellCheck={false}
                        aria-label={labels[k][0] + ' (کد هگز)'}
                        value={current[k].toUpperCase()}
                        disabled={busy}
                        aria-invalid={!isHex(current[k])}
                        onChange={(e) => {
                          const v = e.target.value.trim().toLowerCase();
                          update({ [k]: /^[a-f0-9]{6}$/.test(v) ? '#' + v : v });
                        }}
                      />
                      <input
                        type="color"
                        disabled={busy}
                        value={sample[k]}
                        aria-label={labels[k][0]}
                        onChange={(e) => update({ [k]: e.target.value })}
                      />
                    </span>
                  </div>
                ))}
                <button className="btn btn-ghost" disabled={busy} onClick={() => update(initial)}>
                  <RotateCcw size={15} />
                  بازنشانی {names[selected]} {modes[mode]}
                </button>
                {legacy && (
                  <button className="btn btn-outline" disabled={busy} onClick={() => update(legacy[mode])}>
                    وارد کردن رنگ‌های قبلی ({modes[mode]})
                  </button>
                )}
              </section>
              <section className="card appearance-preview-card">
                <div className="appearance-panel-title">
                  <h3>پیش‌نمایش زنده</h3>
                  <span className="muted small">
                    {names[selected]} · {modes[mode]}
                  </span>
                </div>
                <div
                  className="appearance-sample"
                  style={
                    {
                      background: sample.background,
                      color: sample.text,
                      '--sample-surface': sample.surface,
                      '--sample-accent': sample.accent,
                      '--sample-highlight': sample.highlight,
                      '--sample-primary': sample.primary,
                      '--sample-on': onColor(sample.primary),
                    } as React.CSSProperties
                  }
                >
                  <div className="sample-nav">
                    <span>
                      <Palette size={18} /> سلورا
                    </span>
                    <Bell size={16} />
                  </div>
                  <div className="sample-overview">
                    <h3>نمای کلی فروشگاه</h3>
                    <span className="sample-action">
                      <Package size={15} /> محصول جدید
                    </span>
                  </div>
                  <div className="sample-metrics">
                    <article>
                      <MessageCircle size={18} />
                      <small>گفت‌وگوها</small>
                      <strong>۲۴</strong>
                    </article>
                    <article>
                      <Package size={18} />
                      <small>سفارش‌ها</small>
                      <strong>۱۲</strong>
                    </article>
                  </div>
                  <div className="sample-promo">
                    <Crown size={24} />
                    <strong>اشتراک سلورا</strong>
                    <ArrowUpRight size={17} />
                  </div>
                </div>
              </section>
            </div>
            {problem && (
              <div className="alert alert-error" role="alert">
                {names[problem.key]} {modes[problem.mode]} — {problem.issue}
                <button
                  className="btn btn-ghost"
                  onClick={() => {
                    setMode(problem.mode);
                    setDraft({ ...draft, selected: problem.key });
                  }}
                >
                  ویرایش
                </button>
              </div>
            )}
            <div className="palette-save">
              <span role="status">
                {dirty ? 'ذخیره نشده' : 'فعال'} · {names[selected]}
              </span>
              <button
                className="btn btn-ghost"
                disabled={!dirty || busy}
                onClick={() => {
                  setDraft(saved);
                  setError('');
                }}
              >
                لغو تغییرات
              </button>
              <button className="btn btn-primary" disabled={busy || !dirty || !!problem} onClick={save}>
                <Save size={16} />
                {busy ? 'در حال ذخیره…' : 'اعمال و ذخیره'}
              </button>
            </div>
          </>
        )
      )}
    </div>
  );
}
