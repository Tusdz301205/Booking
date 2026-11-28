// Current MVP48 states only. Labels retain existing Vietnamese presentation.
const labels=values=>Object.freeze(Object.assign(Object.create(null),values));
export const STATUS_LABELS=labels({
  ACTIVE:'Đang hoạt động',INACTIVE:'Tạm ngưng',DRAFT:'Bản nháp',PENDING:'Chờ xử lý',SUBMITTED:'Đã gửi xét duyệt',APPROVED:'Đã duyệt',REJECTED:'Bị từ chối',SUSPENDED:'Đang bị đình chỉ',
  CONFIRMED:'Đã xác nhận',CHECKED_IN:'Khách đã đến',COMPLETED:'Hoàn thành',CANCELLED:'Đã hủy',NO_SHOW:'Không đến',EXPIRED:'Đã hết hạn',PUBLIC:'Đang hiển thị',PRIVATE:'Riêng tư',REVOKED:'Đã thu hồi',
});
export const STATUS_TONES=labels({ACTIVE:'success',INACTIVE:'neutral',DRAFT:'neutral',PENDING:'warning',SUBMITTED:'warning',APPROVED:'success',REJECTED:'danger',SUSPENDED:'danger',CONFIRMED:'info',CHECKED_IN:'info',COMPLETED:'success',CANCELLED:'danger',NO_SHOW:'neutral',EXPIRED:'neutral',PUBLIC:'success',PRIVATE:'neutral',REVOKED:'danger'});
export const DOCUMENT_LABELS=labels({BUSINESS_LICENSE:'Giấy phép kinh doanh',BRANCH_REGISTRATION:'Giấy tờ xác minh chi nhánh',OWNER_ID_CARD:'Giấy tờ định danh người đại diện',TAX_DOCUMENT:'Tài liệu thuế',BUSINESS_REGISTRATION:'Giấy chứng nhận đăng ký doanh nghiệp',TAX_REGISTRATION:'Hồ sơ đăng ký thuế',IDENTITY_DOCUMENT:'Giấy tờ người đại diện',OPERATING_LICENSE:'Giấy phép hoạt động',LOCATION_DOCUMENT:'Giấy tờ địa điểm',SERVICE_LICENSE:'Giấy phép chuyên môn',FIRE_SAFETY:'Hồ sơ phòng cháy chữa cháy',OTHER:'Tài liệu khác'});
export function statusLabel(value,fallback='Chưa xác định'){return STATUS_LABELS[value]||fallback;}
export function statusTone(value){return STATUS_TONES[value]||'neutral';}
export function documentLabel(value){return DOCUMENT_LABELS[value]||'Tài liệu đăng ký';}
