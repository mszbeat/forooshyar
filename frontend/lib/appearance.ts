import { API_BASE } from './api';
import { adminToken } from './admin';
import { type AppearancePalette, validPalette } from './appearance-palette';
type ResponseData={palette:AppearancePalette|null};
export async function getAppearance(admin=false):Promise<AppearancePalette|null>{
 const token=admin?adminToken.get():null;
 const r=await fetch(API_BASE+(admin?'/admin/appearance':'/appearance'),{cache:'no-store',headers:token?{Authorization:'Bearer '+token}:{}});
 if(!r.ok)throw new Error('خواندن تنظیمات ظاهر انجام نشد.');
 const data:ResponseData=await r.json();
 if(data.palette!==null&&!validPalette(data.palette))throw new Error('تنظیمات رنگ نامعتبر است.');
 return data.palette;
}
export async function saveAppearance(palette:AppearancePalette):Promise<AppearancePalette>{
 const token=adminToken.get();
 const r=await fetch(API_BASE+'/admin/appearance',{method:'PUT',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(palette)});
 const data=await r.json().catch(()=>({}));
 if(!r.ok||!validPalette(data.palette))throw new Error(typeof data.message==='string'?data.message:'ذخیره تنظیمات انجام نشد.');
 return data.palette;
}
