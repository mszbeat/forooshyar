export type PaletteMode = 'dark' | 'light';
export const colorKeys = ['background', 'surface', 'text', 'primary', 'accent', 'highlight'] as const;
export type ColorKey = (typeof colorKeys)[number];
export type ThemeColors = Record<ColorKey, string>;
export type Pair = Record<PaletteMode, ThemeColors>;
export const names = { petrol: 'آبی نفتی', jade: 'یشمی', amber: 'کهربایی', coral: 'مرجانی' };
export type Preset = keyof typeof names;
export const presetKeys = Object.keys(names) as Preset[];
export type Collection = { selected: Preset; presets: Record<Preset, Pair> };
export type AppearancePalette = Pair & Partial<Collection>;
export const defaults: Collection = {
  selected: 'petrol',
  presets: {
    petrol: {
      light: {
        background: '#f7fafb',
        surface: '#ffffff',
        text: '#102d3d',
        primary: '#0c4964',
        accent: '#0c4964',
        highlight: '#925311',
      },
      dark: {
        background: '#091820',
        surface: '#102630',
        text: '#ecf7fb',
        primary: '#85d1f1',
        accent: '#91d8f6',
        highlight: '#f5ca87',
      },
    },
    jade: {
      light: {
        background: '#fcfdf9',
        surface: '#ffffff',
        text: '#112f2c',
        primary: '#006958',
        accent: '#006958',
        highlight: '#875216',
      },
      dark: {
        background: '#081a17',
        surface: '#112b26',
        text: '#ecfaf4',
        primary: '#79e2be',
        accent: '#76ddbd',
        highlight: '#f6ce8e',
      },
    },
    amber: {
      light: {
        background: '#fffdf6',
        surface: '#ffffff',
        text: '#302614',
        primary: '#ffbe35',
        accent: '#865000',
        highlight: '#7b4806',
      },
      dark: {
        background: '#1d170c',
        surface: '#2e2618',
        text: '#fff7dd',
        primary: '#ffc353',
        accent: '#ffcf73',
        highlight: '#ffe3ae',
      },
    },
    coral: {
      light: {
        background: '#fffaf6',
        surface: '#ffffff',
        text: '#351e21',
        primary: '#ff856d',
        accent: '#a3362e',
        highlight: '#87364b',
      },
      dark: {
        background: '#201416',
        surface: '#322024',
        text: '#fff1ed',
        primary: '#ff9784',
        accent: '#ffad9e',
        highlight: '#fad396',
      },
    },
  },
};
export function activePalette(c: Collection): AppearancePalette {
  return { ...c, ...c.presets[c.selected] };
}
export const defaultAppearance = activePalette(defaults);
export function collectionOf(p: AppearancePalette | null): Collection {
  return p?.selected && p.presets ? { selected: p.selected, presets: p.presets } : defaults;
}
export const labels: Record<ColorKey, [string, string]> = {
  background: ['پس‌زمینه', 'صفحه‌های سایت'],
  surface: ['سطح کارت‌ها', 'کارت‌ها و منوها'],
  text: ['متن اصلی', 'عنوان‌ها و متن رابط'],
  primary: ['رنگ اصلی', 'دکمه‌های اصلی'],
  accent: ['رنگ تأکیدی', 'لینک‌ها و انتخاب‌ها'],
  highlight: ['رنگ ویژه', 'نشان‌ها و جزئیات برجسته'],
};
export function isHex(v: unknown): v is string {
  return typeof v === 'string' && /^#[a-fA-F0-9]{6}$/.test(v);
}
function validPair(p: Pair) {
  return (['dark', 'light'] as const).every((mode) => colorKeys.every((k) => isHex(p?.[mode]?.[k])));
}
export function validPalette(input: unknown): input is AppearancePalette {
  const p = input as AppearancePalette;
  if (!validPair(p)) return false;
  if (!p.presets && !p.selected) return true;
  return !!p.selected && presetKeys.includes(p.selected) && presetKeys.every((k) => validPair(p.presets![k]));
}
function luminance(hex: string) {
  const v = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return v[0] * 0.2126 + v[1] * 0.7152 + v[2] * 0.0722;
}
export function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function onColor(color: string) {
  return contrast(color, '#ffffff') >= contrast(color, '#000000') ? '#ffffff' : '#000000';
}
export function colorIssue(t: ThemeColors) {
  if (colorKeys.some((k) => !isHex(t[k]))) return 'کد رنگ باید شش رقم هگز داشته باشد.';
  if (contrast(t.text, t.background) < 4.5 || contrast(t.text, t.surface) < 4.5)
    return 'متن باید با پس‌زمینه و سطح کارت کنتراست کافی داشته باشد.';
  if ([t.accent, t.highlight].some((c) => contrast(c, t.background) < 4.5 || contrast(c, t.surface) < 4.5))
    return 'رنگ تأکیدی و ویژه باید از پس‌زمینه و کارت قابل تشخیص باشند.';
  return '';
}
// The same variables are rendered on the server, cached for first paint, and
// updated in place when an admin publishes without reloading open pages.
export function variables(p: AppearancePalette) {
  const vars: Record<string, string> = {};
  for (const mode of ['light', 'dark'] as const) {
    const prefix = '--appearance-' + mode + '-';
    for (const key of colorKeys) vars[prefix + key] = p[mode][key];
    vars[prefix + 'on-primary'] = onColor(p[mode].primary);
    vars[prefix + 'on-accent'] = onColor(p[mode].accent);
  }
  return vars;
}
export function applyAppearance(p: AppearancePalette) {
  const root = document.documentElement;
  const vars = variables(p);
  for (const [key, value] of Object.entries(vars)) root.style.setProperty(key, value);
  root.dataset.preset = p.selected || 'petrol';
  const source = defaults.presets[p.selected || 'petrol'];
  const custom = colorKeys.some((k) => source.light[k] !== p.light[k]);
  root.toggleAttribute('data-custom-light', custom);
  return { vars, preset: root.dataset.preset, custom };
}
export const cacheKey = 'sellora.site-appearance.v2';
export const modeKey = 'sellora.mode';
// No network or hydration round trip before the device preference takes effect.
export const firstPaint = `(()=>{
 const root=document.documentElement;
 let mode='system',cache;
 try{mode=localStorage.getItem('${modeKey}');cache=JSON.parse(localStorage.getItem('${cacheKey}'))}catch{}
 if(mode!=='light'&&mode!=='dark')mode='system';
 root.dataset.mode=mode;
 root.dataset.theme=mode==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):mode;
 if(cache && ${JSON.stringify(presetKeys)}.includes(cache.preset)){
  root.dataset.preset=cache.preset;
  root.toggleAttribute('data-custom-light',cache.custom===true);
  for(const k of ${JSON.stringify(Object.keys(variables(defaultAppearance)))}) {
   const value=cache.vars?.[k];
   if(/^#[a-f0-9]{6}$/i.test(value))root.style.setProperty(k,value);
  }
 }
})()`;
