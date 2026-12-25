export type PaletteMode = 'dark' | 'light';
export const colorKeys = ['background','surface','text','primary','accent','highlight'] as const;
export type ColorKey = typeof colorKeys[number];
export type ThemeColors = Record<ColorKey,string>;
export type AppearancePalette = Record<PaletteMode,ThemeColors>;
export const defaultAppearance:AppearancePalette = {
  dark:{background:'#080809',surface:'#141416',text:'#f5f5f6',primary:'#08747c',accent:'#80c9d0',highlight:'#dfbd72'},
  light:{background:'#f4f6f7',surface:'#ffffff',text:'#172023',primary:'#086c74',accent:'#076d75',highlight:'#94600e'},
};
export const labels:Record<ColorKey,[string,string]> = {
 background:['پس‌زمینه','پس‌زمینه اصلی و پارچه متحرک'],surface:['سطح کارت‌ها','کارت‌ها، جدول‌ها و منوها'],
 text:['متن اصلی','عنوان‌ها و متن رابط'],primary:['رنگ اصلی','دکمه‌های اصلی و اقدامات مهم'],
 accent:['رنگ تأکیدی','لینک‌ها، آیکون‌ها و انتخاب‌ها'],highlight:['رنگ ویژه','نوار اشتراک و نقاط برجسته'],
};
export function validPalette(input:unknown):input is AppearancePalette {
  if(!input||typeof input!=='object')return false;
  const obj=input as AppearancePalette;
  return (['dark','light'] as const).every(mode=>obj[mode]&&colorKeys.every(key=>typeof obj[mode][key]==='string'&&/^#[a-fA-F0-9]{6}$/.test(obj[mode][key])));
}
function luminance(hex:string){
 const v=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
 return v[0]*.2126+v[1]*.7152+v[2]*.0722;
}
export function contrast(a:string,b:string){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
export function onColor(color:string){return contrast(color,'#ffffff')>=contrast(color,'#000000')?'#ffffff':'#000000'}
export function colorIssue(t:ThemeColors){
 if(contrast(t.text,t.background)<4.5||contrast(t.text,t.surface)<4.5)return 'متن باید با پس‌زمینه و سطح کارت کنتراست کافی داشته باشد.';
 if([t.accent,t.highlight].some(c=>contrast(c,t.background)<4.5||contrast(c,t.surface)<4.5))return 'رنگ تأکیدی و ویژه باید از پس‌زمینه و کارت قابل تشخیص باشند.';
 return '';
}
export function applyAppearance(palette:AppearancePalette){
 if(!validPalette(palette))return;
 const root=document.documentElement;
 for(const mode of ['dark','light'] as const){
  for(const key of colorKeys)root.style.setProperty('--appearance-'+mode+'-'+key,palette[mode][key]);
  root.style.setProperty('--appearance-'+mode+'-on-primary',onColor(palette[mode].primary));
  root.style.setProperty('--appearance-'+mode+'-on-accent',onColor(palette[mode].accent));
 }
 root.removeAttribute('data-palette');
 root.dataset.palette='custom';
}
