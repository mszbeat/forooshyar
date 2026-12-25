'use client';
import { useEffect } from 'react';
import { getAppearance } from '@/lib/appearance';
import { applyAppearance,defaultAppearance,validPalette,type AppearancePalette } from '@/lib/appearance-palette';
const key='sellora.site-appearance.v1';
export function publishAppearance(palette:AppearancePalette){
 applyAppearance(palette);
 try{localStorage.setItem(key,JSON.stringify(palette))}catch{}
 window.dispatchEvent(new Event('sellora:appearance'));
}
export function AppearanceProvider(){
 useEffect(()=>{
  let active=true,revision=0;
  const cached=()=>{try{const p=JSON.parse(localStorage.getItem(key)||'null');if(validPalette(p))applyAppearance(p)}catch{}};
  const load=()=>{const v=++revision;void getAppearance().then(p=>{if(active&&v===revision){const next=p||defaultAppearance;applyAppearance(next);try{localStorage.setItem(key,JSON.stringify(next))}catch{}}}).catch(()=>{})};
  const updated=()=>{++revision;cached()};
  const storage=(event:StorageEvent)=>{if(event.key===key)updated()};
  cached();load();
  window.addEventListener('focus',load);window.addEventListener('storage',storage);window.addEventListener('sellora:appearance',updated);
  return()=>{active=false;window.removeEventListener('focus',load);window.removeEventListener('storage',storage);window.removeEventListener('sellora:appearance',updated)};
 },[]);
 return null;
}
