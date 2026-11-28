const PREFIX='glowme.booking-draft.v1:',TTL=24*3600000;
const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const scope=user=>user?.id&&user?.sessionId?JSON.stringify([user.id,user.sessionId]):null;
const identity=value=>value&&['service','combo'].includes(value.kind)&&uuid(value.itemId)&&uuid(value.branchId)&&['single','recurring'].includes(value.mode);
const key=(user,target)=>scope(user)&&identity(target)?PREFIX+scope(user)+':'+JSON.stringify(target):null;
const text=(value,max)=>typeof value==='string'&&value.length<=max?value:'';
export function readBookingDraft(user,target){
 const id=key(user,target);if(!id)return null;
 try{const row=JSON.parse(sessionStorage.getItem(id));
  if(!row||row.owner!==scope(user)||!identity(row.target)||!Number.isFinite(row.savedAt)||row.savedAt>Date.now()||Date.now()-row.savedAt>TTL||row.unresolved)return null;
  const d=row.data;if(!d||!Number.isInteger(d.quantity)||d.quantity<1||d.quantity>100||!/^\d{4}-\d{2}-\d{2}$/.test(d.date)||!Number.isFinite(Date.parse(d.date)))return null;
  if(d.variantId&&!uuid(d.variantId)||d.staffId&&!uuid(d.staffId))return null;
  return {variantId:d.variantId||'',staffId:d.staffId||'',quantity:d.quantity,date:d.date,contact:{name:text(d.contact?.name,120),phone:text(d.contact?.phone,20),email:text(d.contact?.email,254)},note:text(d.note,1000),promotionCode:text(d.promotionCode,32),slotStart:typeof d.slotStart==='string'&&Number.isFinite(Date.parse(d.slotStart))?d.slotStart:null,step:Number.isInteger(d.step)&&d.step>=1&&d.step<=5?d.step:1,frequency:['WEEKLY','BIWEEKLY','MONTHLY'].includes(d.frequency)?d.frequency:'WEEKLY',count:Number.isInteger(d.count)&&d.count>=1&&d.count<=12?d.count:2,time:/^\d{2}:\d{2}$/.test(d.time)?d.time:'09:00'};
 }catch{return null;}
}
export function saveBookingDraft(user,target,data,{unresolved=false}={}){
 const id=key(user,target);if(!id)return;
 try{sessionStorage.setItem(id,JSON.stringify({owner:scope(user),target,data,savedAt:Date.now(),unresolved}));sessionStorage.setItem(PREFIX+'latest',id);}catch{/* A full/disabled browser store must not block checkout. */}
}
export function clearBookingDraft(user,target){const id=key(user,target);if(!id)return;try{sessionStorage.removeItem(id);if(sessionStorage.getItem(PREFIX+'latest')===id)sessionStorage.removeItem(PREFIX+'latest');}catch{}}
export function latestBookingDraft(user){
 try{const id=sessionStorage.getItem(PREFIX+'latest');if(!id?.startsWith(PREFIX+scope(user)+':'))return null;const row=JSON.parse(sessionStorage.getItem(id));if(!identity(row?.target)||!readBookingDraft(user,row.target))return null;
  return {href:'/customer/book?'+new URLSearchParams({[row.target.kind==='service'?'serviceId':'comboId']:row.target.itemId,...(row.target.mode==='recurring'?{repeat:'1'}:{})}),savedAt:row.savedAt};
 }catch{return null;}
}
export function clearAllBookingDrafts(){try{for(const id of Object.keys(sessionStorage))if(id.startsWith(PREFIX))sessionStorage.removeItem(id);}catch{}}
