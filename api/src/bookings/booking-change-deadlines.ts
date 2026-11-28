/** Cancellation uses the purchased deposit terms; rescheduling uses current branch terms. */
export function bookingChangeDeadlines(startAt:Date,cancellationHours:number,rescheduleHours:number){
 return {cancellationHours,rescheduleHours,cancellationDeadlineAt:new Date(+startAt-cancellationHours*3600000).toISOString(),rescheduleDeadlineAt:new Date(+startAt-rescheduleHours*3600000).toISOString(),serverNow:new Date().toISOString()};
}
