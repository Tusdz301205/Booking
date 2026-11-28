import fs from 'node:fs/promises';
// Explicit maintenance command; never touches PostgreSQL or existing addresses.
const base='https://production.cas.so/address-kit/latest/';
const read=async path=>{const response=await fetch(base+path,{signal:AbortSignal.timeout(15000),redirect:'error'});if(!response.ok)throw Error('AddressKit HTTP '+response.status);return response.json();};
const [p,w]=await Promise.all([read('provinces'),read('communes')]);
if(!Array.isArray(p.provinces)||p.provinces.length<30||!Array.isArray(w.communes)||w.communes.length<3000)throw Error('Incomplete catalog; snapshot unchanged');
const codes=new Set(p.provinces.map(p=>p.code));
if(p.provinces.some(p=>!/^\d{2}$/.test(p.code)||typeof p.name!=='string')||w.communes.some(w=>!/^\d{5}$/.test(w.code)||typeof w.name!=='string'||!codes.has(w.provinceCode))||new Set(w.communes.map(w=>w.code)).size!==w.communes.length)throw Error('Invalid catalog; snapshot unchanged');
const provinces=p.provinces.map(({code,name,administrativeLevel})=>({code,name,administrativeLevel}));
const communes=w.communes.map(({code,name,provinceCode,administrativeLevel})=>({code,name,provinceCode,administrativeLevel}));
const fetchedAt=new Date().toISOString().slice(0,10),target=new URL('../../src/locations/addresskit-snapshot.ts',import.meta.url);
await fs.writeFile(target,'// AddressKit latest snapshot fetched '+fetchedAt+'. Source: https://production.cas.so/address-kit/latest/communes\nexport const snapshot = '+JSON.stringify({fetchedAt,provinces,communes})+' as const;\n');
console.log(JSON.stringify({fetchedAt,provinces:provinces.length,communes:communes.length,databaseChanged:false}));
