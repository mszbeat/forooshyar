import test from 'node:test';
import assert from 'node:assert/strict';
import { AppearanceService, parseAppearance } from '../src/appearance/appearance';
const valid={dark:{background:'#080809',surface:'#141416',text:'#f5f5f6',primary:'#08747c',accent:'#80c9d0',highlight:'#dfbd72'},light:{background:'#f4f6f7',surface:'#ffffff',text:'#172023',primary:'#086c74',accent:'#076d75',highlight:'#94600e'}};
test('site appearance accepts both safe themes, rejects injection, extra fields and poor contrast',()=>{
 assert.deepEqual(parseAppearance(valid),valid);
 assert.throws(()=>parseAppearance({...valid,dark:{...valid.dark,primary:'#abc; background:red'}}));
 assert.throws(()=>parseAppearance({...valid,dark:{...valid.dark,text:'#080809'}}));
 assert.throws(()=>parseAppearance({...valid,dark:{...valid.dark,accent:'#080809'}}));
 assert.throws(()=>parseAppearance({...valid,dark:{...valid.dark,unexpected:'#ffffff'}}));
});
test('site appearance returns default indicator when absent and persists validated palette with owner audit',async()=>{
 let row:any;let audit:any;
 const service=new AppearanceService({appSetting:{findUnique:async()=>row,upsert:async({create}:any)=>{row=create}}} as any,{record:(event:any)=>audit=event} as any);
 assert.deepEqual(await service.get(),{palette:null});
 await service.save(valid,'admin-test');
 assert.equal(row.key,'SITE_APPEARANCE');assert.equal(row.updatedBy,'admin-test');assert.equal(audit.userId,'admin-test');
 assert.deepEqual(await service.get(),{palette:valid});
 await assert.rejects(service.save({...valid,dark:{...valid.dark,text:'#080809'}},'other'));
 assert.deepEqual(await service.get(),{palette:valid});
});
