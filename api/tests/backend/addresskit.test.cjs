const {test}=require('node:test'),assert=require('node:assert/strict');
const moduleUnderTest=()=>import('../../dist/locations/addresskit.js');
test('AddressKit deduplicates concurrent requests, caches current catalog and rejects foreign wards',async()=>{
 const {AddressKit}=await moduleUnderTest();let calls=0;const api=new AddressKit(async url=>{calls++;return {ok:true,json:async()=>url.endsWith('/provinces')?{provinces:[{code:'79',name:'TP.HCM'}]}:{communes:[{code:'26734',name:'Phường Bến Thành',provinceCode:'79'}]}};});
 const rows=await Promise.all(Array.from({length:10},()=>api.provinces()));assert.equal(calls,1);assert.equal(rows[0].source,'ADDRESSKIT');
 const input={provinceCode:'79',wardCode:'26734',addressDetail:' 12 Nguyễn Huệ ',provinceName:'FORGED',wardName:'FORGED'};const result=await api.resolve(input);assert.equal(result.provinceName,'TP.HCM');assert.equal(result.wardName,'Phường Bến Thành');assert.equal(result.addressDetail,'12 Nguyễn Huệ');assert.equal(calls,2);
 await assert.rejects(()=>api.resolve({...input,wardCode:'00004'}),/Ward does not belong/);await assert.rejects(()=>api.wards('../auth'),/Invalid province/);
});
test('AddressKit offline fallback includes all provinces and special zones, preserves leading zero codes',async()=>{
 const {AddressKit}=await moduleUnderTest();const api=new AddressKit(async()=>{throw Error('offline')});const p=await api.provinces();assert.equal(p.source,'SNAPSHOT');assert.equal(p.items.length,34);assert.ok(p.items.find(p=>p.code==='01'));
 const wards=await api.wards('79');assert.ok(wards.items.some(w=>/Đặc khu/.test(w.name)));assert.ok(wards.items.every(w=>w.provinceCode==='79'));
 await assert.rejects(()=>api.resolve({provinceCode:'79',wardCode:'00004',addressDetail:'12 đường A'}),/Ward does not belong/);
 await assert.rejects(()=>api.resolve({provinceCode:'79',wardCode:'26734',addressDetail:' '}),/Select a province/);
});
test('AddressKit retries after fallback TTL and uses last successful catalog on outage',async()=>{
 const {AddressKit}=await moduleUnderTest();let clock=0,offline=false,calls=0;const api=new AddressKit(async()=>{calls++;if(offline)throw Error('offline');return{ok:true,json:async()=>({provinces:[{code:'79',name:'TP.HCM'}]})}},()=>clock);
 await api.provinces();clock=86400001;offline=true;assert.equal((await api.provinces()).source,'STALE_CACHE');assert.equal((await api.provinces()).items.length,1);assert.equal(calls,2);clock+=60001;offline=false;assert.equal((await api.provinces()).source,'ADDRESSKIT');assert.equal(calls,3);
});
test('Administrative address maps to legacy HCMC ward without replacing existing rows',async()=>{
 const {bindAddressWard}=await moduleUnderTest();const calls=[];const tx={province:{upsert:async arg=>{calls.push(arg);return{id:'existing-province'}}},ward:{upsert:async arg=>{calls.push(arg);return{id:'existing-ward'}}}};
 assert.equal(await bindAddressWard(tx,{provinceCode:'79',provinceName:'TP.HCM',wardCode:'26734',wardName:'Bến Thành'}),'existing-ward');assert.deepEqual(calls[0].update,{});assert.deepEqual(calls[1].update,{});assert.equal(calls[1].where.provinceId_code.code,'26734');await assert.rejects(()=>bindAddressWard(tx,{provinceCode:'01'}),/currently available/);
});
