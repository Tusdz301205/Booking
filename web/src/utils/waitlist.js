import {publicTarget} from './publicCatalog';
import {parseDepositQuote} from './customerBooking/depositContract';
const fail=()=>{throw new Error('Dữ liệu danh sách chờ chưa hợp lệ. Vui lòng tải lại.');};
const instant=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value?value:fail();
export function waitlistEntry(row){
 if(!row||!['WAITING','OFFERED','BOOKED','CANCELLED','EXPIRED','UNAVAILABLE'].includes(row.status)||typeof row.label!=='string'||!row.label.trim()||row.label.length>500||!Array.isArray(row.offers)||row.offers.length>10)fail();
 publicTarget(row.id);if(publicTarget(row.branchId)!==publicTarget(row.branch?.id)||typeof row.branch?.name!=='string'||typeof row.branch?.address!=='string')fail();publicTarget(row.branch.businessId);instant(row.date);
 if(!Number.isInteger(row.fromMinute)||!Number.isInteger(row.toMinute)||row.fromMinute<0||row.toMinute>1440||row.fromMinute>=row.toMinute)fail();
 for(const offer of row.offers){publicTarget(offer.id);instant(offer.startAt);instant(offer.endAt);instant(offer.expiresAt);if(!['PENDING','ACCEPTED','DECLINED','EXPIRED','UNAVAILABLE','CANCELLED'].includes(offer.status)||offer.startAt>=offer.endAt||offer.expiresAt>offer.startAt||(offer.status==='ACCEPTED')!==Boolean(offer.bookingId))fail();if(offer.bookingId)publicTarget(offer.bookingId);}
 return row;
}
export function waitlistPrice(row){
 if(typeof row?.bookingQuote!=='string'||!/^[a-f0-9]{64}$/.test(row.bookingQuote))fail();
 if(!row||typeof row.totalEstimatedAmount!=='string'||!/^\d+\.\d{2}$/.test(row.totalEstimatedAmount))fail();
 const d=row.walletDeposit;if(d&&(!/^\d+$/.test(d.depositVnd)||!/^\d+$/.test(d.remainingVnd)||!/^[a-f0-9]{64}$/.test(d.quote)))fail();
 return {...row,...(row.deposit?{deposit:parseDepositQuote(row.deposit)}:{})};
}
