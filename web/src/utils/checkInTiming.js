export function checkInTiming(booking,elapsed=0){
 const opens=Date.parse(booking?.checkInAvailableAt),serverNow=Date.parse(booking?.serverNow);
 const known=Number.isFinite(opens)&&Number.isFinite(serverNow);
 return {known,tooEarly:known&&booking.status==='CONFIRMED'&&serverNow+Math.max(0,elapsed)<opens,availableAt:booking?.checkInAvailableAt};
}
export function noShowTiming(booking,elapsed=0){
 const opens=Date.parse(booking?.noShowAvailableAt),serverNow=Date.parse(booking?.serverNow);
 const known=Number.isFinite(opens)&&Number.isFinite(serverNow);
 return {known,tooEarly:known&&booking.status==='CONFIRMED'&&serverNow+Math.max(0,elapsed)<opens,availableAt:booking?.noShowAvailableAt};
}
