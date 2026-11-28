import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { IsOptional, IsString, Length, Matches } from 'class-validator';
import { Transform } from 'class-transformer';
import { snapshot } from './addresskit-snapshot.js';
import type { Prisma } from '../generated/prisma/client.js';

export const addressFields = ['provinceCode','provinceName','wardCode','wardName','addressDetail'] as const;
export interface AddressFields { provinceCode?:string|null; provinceName?:string|null; wardCode?:string|null; wardName?:string|null; addressDetail?:string|null }
const trim=({value}:{value:unknown})=>typeof value==='string'?value.trim():value;
export class AddressFieldsDto implements AddressFields {
 @IsOptional() @Matches(/^\d{2}$/) provinceCode?:string;
 @IsOptional() @Matches(/^\d{5}$/) wardCode?:string;
 @IsOptional() @IsString() @Length(1,150) provinceName?:string;
 @IsOptional() @IsString() @Length(1,150) wardName?:string;
 @IsOptional() @Transform(trim) @IsString() @Length(3,300) addressDetail?:string;
}
type Locality={code:string;name:string;provinceCode?:string;administrativeLevel?:string};
type Entry={items:Locality[];source:'ADDRESSKIT'|'SNAPSHOT'|'STALE_CACHE';fetchedAt:string};
// Fixed upstream origin: callers can never supply a URL or credential.
export class AddressKit {
 private cache=new Map<string,{value:Entry;expires:number}>();
 private pending=new Map<string,Promise<Entry>>();
 constructor(private readonly transport:typeof fetch=(...args)=>globalThis.fetch(...args),private readonly now=()=>Date.now()){}
 private async list(path:string,key:'provinces'|'communes',fallback:readonly Locality[]):Promise<Entry>{
  const cached=this.cache.get(path);if(cached&&cached.expires>this.now())return cached.value;
  const pending=this.pending.get(path);if(pending)return pending;
  const job=(async()=>{
   let value:Entry;
   try{
    const response=await this.transport('https://production.cas.so/address-kit/latest/'+path,{signal:AbortSignal.timeout(5000),redirect:'error'});
    if(!response.ok)throw new Error('AddressKit unavailable');
    const data=await response.json() as Record<string,unknown>;const rows=data[key];
    if(!Array.isArray(rows)||!rows.length||rows.length>10000||rows.some(r=>!r||typeof r.code!=='string'||!(key==='provinces'?/^\d{2}$/:/^\d{5}$/).test(r.code)||typeof r.name!=='string'||!r.name.trim()||r.name.length>150||key==='communes'&&(typeof r.provinceCode!=='string'||r.provinceCode!==path.split('/')[1])))throw new Error('Invalid AddressKit response');
    value={items:rows.map(r=>({code:r.code,name:r.name,administrativeLevel:r.administrativeLevel, ...(key==='communes'?{provinceCode:r.provinceCode}:{})})),source:'ADDRESSKIT',fetchedAt:new Date(this.now()).toISOString()};
   }catch{
    value=cached?{...cached.value,source:'STALE_CACHE'}:{items:fallback.map(r=>({...r})),source:'SNAPSHOT',fetchedAt:snapshot.fetchedAt};
    if(!value.items.length)throw new ServiceUnavailableException('Address catalog unavailable. Please retry.');
   }
   this.cache.set(path,{value,expires:this.now()+(value.source==='ADDRESSKIT'?86400000:60000)});return value;
  })();
  this.pending.set(path,job);try{return await job;}finally{this.pending.delete(path);}
 }
 provinces(){return this.list('provinces','provinces',snapshot.provinces);}
 async wards(code:string){
  if(!/^\d{2}$/.test(code)||(await this.provinces()).items.every(p=>p.code!==code))throw new BadRequestException('Invalid province code');
  const result=await this.list('provinces/'+code+'/communes','communes',snapshot.communes.filter(w=>w.provinceCode===code));
  if(result.items.some(w=>w.provinceCode!==code))throw new ServiceUnavailableException('Invalid province catalog');return result;
 }
 async resolve(input:AddressFields){
  if(typeof input.provinceCode!=='string'||typeof input.wardCode!=='string'||typeof input.addressDetail!=='string'||input.addressDetail.trim().length<3||input.addressDetail.trim().length>300)throw new BadRequestException('Select a province, ward and detailed address');
  const p=(await this.provinces()).items.find(p=>p.code===input.provinceCode);
  const w=(await this.wards(input.provinceCode)).items.find(w=>w.code===input.wardCode);
  if(!p||!w)throw new BadRequestException('Ward does not belong to selected province');
  return {provinceCode:p.code,provinceName:p.name,wardCode:w.code,wardName:w.name,addressDetail:input.addressDetail.trim()};
 }
 async format(input:AddressFields){const a=await this.resolve(input);return [a.addressDetail,a.wardName,a.provinceName].join(', ');}
}
export const addressKit=new AddressKit();
export async function bindAddressWard(tx:Prisma.TransactionClient,input:AddressFields){
 // Preserve existing HCMC eligibility rules and legacy foreign keys.
 if(input.provinceCode!=='79')throw new BadRequestException('Branch registration is currently available in Ho Chi Minh City');
 const province=await tx.province.upsert({where:{code:'HCM'},create:{code:'HCM',name:input.provinceName!},update:{}});
 const ward=await tx.ward.upsert({where:{provinceId_code:{provinceId:province.id,code:input.wardCode!}},create:{provinceId:province.id,code:input.wardCode!,name:input.wardName!},update:{}});return ward.id;
}
