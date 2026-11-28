import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';

export function rescheduleTiming(startAt:Date,requestedAt:Date,hours:number){
 const rescheduleDeadlineAt=new Date(+startAt-hours*3600000);
 return {rescheduleDeadlineAt,lateReschedule:+requestedAt>+rescheduleDeadlineAt};
}
export function assertHeldRescheduleDeposit(deposit:{status:string;fundingSource:string}|null){
 if(!deposit||deposit.status!=='HELD'||deposit.fundingSource!=='SIMULATED_WALLET')throw new ConflictException('Chỉ được xin đổi muộn khi tiền cọc còn đang giữ và chưa được xử lý.');
}
export function assertLateRescheduleApproval(owner:boolean,confirmed:unknown,note:string|null){
 if(!owner)throw new ForbiddenException('Chỉ chủ doanh nghiệp được duyệt ngoại lệ đổi lịch muộn.');
 if(confirmed!==true||!note?.trim())throw new BadRequestException('Cần xác nhận duyệt ngoại lệ và nhập lý do đồng ý đổi muộn.');
}
