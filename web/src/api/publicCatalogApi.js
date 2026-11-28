import {withRequestDeadline} from '../utils/requestDeadline.js';
import {sanitizeApiErrorMessage} from '../utils/requestError';

const PUBLIC_API_BASE=import.meta.env?.VITE_API_BASE||'/api/v1',PUBLIC_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const publicId=value=>{if(!PUBLIC_UUID.test(value??''))throw new Error('Mã nội dung công khai không hợp lệ.');return encodeURIComponent(value);};
const publicKind=(value,allowed)=>{if(!allowed.includes(value))throw new Error('Loại nội dung công khai không hợp lệ.');return value;};
const publicQuery=(input={},keys=[])=>{const params=new URLSearchParams({page:input.page??1,limit:input.limit??20});for(const key of keys)if(input[key]!=null&&input[key]!=='')params.set(key,String(input[key]));return '?'+params;};
async function publicRead(route) {
  // Guest discovery must never send Owner/Admin cookies or rotate credentials.
  return withRequestDeadline(async signal=>{
  const response=await fetch(PUBLIC_API_BASE+route,{method:'GET',credentials:'omit',signal});let value=null;
  try{value=await response.json();}catch{if(response.ok)throw new Error('Nội dung công khai trả về không hợp lệ.');}
  if(!response.ok){const raw=Array.isArray(value?.message)?value.message.filter(x=>typeof x==='string').join('; '):value?.message,error=new Error(sanitizeApiErrorMessage(response.status,raw));error.status=response.status;throw error;}
  return value;
  });
}
export const publicCatalogApi=Object.freeze({
  businesses:q=>publicRead('/business'+publicQuery(q,['search','districtId','wardId','categoryId'])),
  business:id=>publicRead('/business/'+publicId(id)+'/detail'),
  branches:(businessId,q)=>publicRead('/branches/business/'+publicId(businessId)+publicQuery(q)),
  branch:id=>publicRead('/branches/'+publicId(id)),
  branchHours:id=>publicRead('/branches/'+publicId(id)+'/working-hours'),
  services:q=>publicRead('/services'+publicQuery(q,['search','branchId','businessId','categoryId','districtId','wardId','minPrice','maxPrice','sort'])),
  service:id=>publicRead('/services/'+publicId(id)),
  categories:q=>publicRead('/services/categories'+publicQuery(q,['search','businessId'])),
  variants:(serviceId,q)=>publicRead('/services/'+publicId(serviceId)+'/variants'+publicQuery(q)),
  staff:q=>publicRead('/staff'+publicQuery(q,['search','branchId','serviceId'])),
  staffMember:id=>publicRead('/staff/'+publicId(id)),
  staffServices:(id,q)=>publicRead('/staff/'+publicId(id)+'/services'+publicQuery(q)),
  combos:q=>publicRead('/combos'+publicQuery(q,['search','branchId'])),
  combo:id=>publicRead('/combos/'+publicId(id)),
  districts:q=>publicRead('/locations/districts'+publicQuery(q,['search'])),
  wards:q=>publicRead('/locations/public-wards'+publicQuery(q,['search'])),
  promotionFeed:q=>publicRead('/promotions/public'+publicQuery(q)),
  promotions:(kind,id,q)=>publicRead('/promotions/'+publicKind(kind,['branch','service','combo'])+'/'+publicId(id)+publicQuery(q,['search','includeCodes'])),
  reviews:(kind,id,q)=>publicRead('/reviews/'+publicKind(kind,['business','service','staff'])+'/'+publicId(id)+publicQuery(q,['rating'])),
  gallery:(kind,id,q)=>publicRead('/media/gallery/public/'+publicKind(kind,['business','branch','service','combo','staff'])+'/'+publicId(id)+publicQuery(q)),
  resultPhotos:(serviceId,q)=>publicRead('/media/result-photos/public/'+publicId(serviceId)+publicQuery(q)),
});
