// UI affordances only; every resource API enforces current authority again.
// Mirrors NEW backend common/permissions.ts. StaffProfile is never an account role.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SALON_ROLES=new Set(['BUSINESS_OWNER','RECEPTIONIST']);
const ROLE_PERMISSIONS=Object.freeze({
  CUSTOMER:['account.self','customer.booking','customer.review','customer.saved','customer.profile','notification.self'],
  BUSINESS_OWNER:['account.self','owner.onboard','business.manage','branch.read','branch.manage','catalog.manage','staff.manage','booking.read','booking.confirm','booking.reject','booking.checkin','booking.cancel','booking.noShow','booking.complete','change.review','promotion.manage','media.manage','media.publish','media.readPrivate','reports.owner','notification.self'],
  RECEPTIONIST:['account.self','branch.read','booking.read','booking.confirm','booking.reject','booking.checkin','booking.noShow','change.review','notification.self'],
  PLATFORM_ADMIN:['account.self','admin.accounts','admin.approve','admin.notifications','reports.admin','notification.self'],
});
const empty=()=>({user:null,accessToken:null,initialized:true});
export const CUSTOMER_ACCOUNT_REQUIRED='Vui lòng dùng tài khoản khách hàng riêng trên ứng dụng Mobile để đặt lịch, lưu dịch vụ hoặc đánh giá.';
export function activeScopes(user,now=Date.now()){
  return (Array.isArray(user?.scopes)?user.scopes:[]).filter(s=>{
    if(!s||!Object.hasOwn(ROLE_PERMISSIONS,s.code))return false;
    if(s.expiresAt!=null&&!(Date.parse(s.expiresAt)>now))return false;
    if(['CUSTOMER','PLATFORM_ADMIN'].includes(s.code))return s.businessId==null&&s.branchId==null;
    return UUID.test(s.businessId??'')&&(s.code==='BUSINESS_OWNER'?s.branchId==null:UUID.test(s.branchId??''));
  });
}
export function sessionState(result){
  if(!result?.accessToken||typeof result.accessToken!=='string'||!UUID.test(result.sessionId??'')||!UUID.test(result.user?.id??'')||!Array.isArray(result.scopes))return empty();
  const workspace=result.workspace,sessionType={SALON:'salon',PLATFORM:'admin',CUSTOMER:'customer'}[workspace];if(!sessionType)return empty();
  const supplied=result.scopes.map(s=>s&&({code:s.role,businessId:s.businessId??null,branchId:s.branchId??null,expiresAt:s.expiresAt??null}));
  const scopes=activeScopes({scopes:supplied});
  if(scopes.length!==supplied.length||scopes.some(s=>workspace==='SALON'?!SALON_ROLES.has(s.code):s.code!==(workspace==='PLATFORM'?'PLATFORM_ADMIN':'CUSTOMER')))return empty();
  const onboardingRequired=result.onboardingRequired===true&&workspace==='SALON'&&scopes.length===0;
  if(!scopes.length&&!onboardingRequired)return empty();
  const roles=onboardingRequired?['BUSINESS_OWNER']:[...new Set(scopes.map(s=>s.code))];
  const permissions=[...new Set(scopes.flatMap(s=>ROLE_PERMISSIONS[s.code]).concat(onboardingRequired?['account.self','notification.self','owner.onboard']:[]))];
  return {user:{id:result.user.id,email:result.user.email,fullName:result.user.fullName,sessionId:result.sessionId,workspace,sessionType,onboardingRequired,scopes,roles,permissions},accessToken:result.accessToken,initialized:true};
}
export function isCustomerAccount(user){return user?.workspace==='CUSTOMER'&&user?.sessionType==='customer'&&activeScopes(user).some(s=>s.code==='CUSTOMER')&&!activeScopes(user).some(s=>s.code!=='CUSTOMER');}
export function roleAt(user,code,tenantId=null,branchId=null){return activeScopes(user).some(s=>s.code===code&&(tenantId==null||s.businessId===tenantId)&&(branchId==null||s.branchId===branchId));}
export function activeContextFor(user,businessId=null){const scopes=activeScopes(user),scope=businessId?scopes.find(s=>s.code==='BUSINESS_OWNER'&&s.businessId===businessId):scopes.find(s=>s.code==='BUSINESS_OWNER')||scopes.find(s=>s.code==='RECEPTIONIST');return {tenantId:scope?.businessId??null,branchId:scope?.branchId??null};}
export function canAt(user,permission,ctx={}){
  if(!UUID.test(user?.id??'')||!UUID.test(user?.sessionId??''))return false;
  if(['account.self','notification.self'].includes(permission))return (!ctx.ownerUserId||ctx.ownerUserId===user.id)&&(activeScopes(user).length>0||user.onboardingRequired===true&&user.workspace==='SALON');
  if(permission==='owner.onboard'&&user.workspace==='SALON'&&user.onboardingRequired===true)return true;
  const businessId=ctx.businessId??ctx.tenantId,hasScope=businessId!=null||ctx.branchId!=null;
  return activeScopes(user).some(s=>{
    if(!ROLE_PERMISSIONS[s.code].includes(permission))return false;
    if(s.code==='PLATFORM_ADMIN')return !hasScope&&(permission.startsWith('admin.')||permission==='reports.admin');
    if(s.code==='CUSTOMER')return isCustomerAccount(user)&&!hasScope&&(!ctx.ownerUserId||ctx.ownerUserId===user.id);
    if(s.code==='BUSINESS_OWNER')return (!businessId||businessId===s.businessId)&&(!ctx.branchId||Boolean(businessId));
    return (!hasScope||Boolean(ctx.branchId))&&(!businessId||businessId===s.businessId)&&(!ctx.branchId||ctx.branchId===s.branchId);
  });
}
export function bookingCapabilities(user,booking){
  const tenantId=booking?.businessId||booking?.raw?.branch?.businessId||booking?.raw?.businessId,branchId=booking?.branchId,ctx={tenantId,branchId};
  const owner=Boolean(tenantId)&&roleAt(user,'BUSINESS_OWNER',tenantId),receptionist=Boolean(branchId)&&roleAt(user,'RECEPTIONIST',tenantId??null,branchId),permitted=p=>Boolean(tenantId&&branchId)&&canAt(user,p,ctx);
  return {owner,frontDesk:owner||receptionist,canUpdate:permitted('booking.confirm')||permitted('booking.reject'),canConfirm:permitted('booking.confirm'),canReject:permitted('booking.reject'),canCheckIn:permitted('booking.checkin'),canCancel:permitted('booking.cancel'),canNoShow:permitted('booking.noShow'),canAssign:false,canProvide:false,canComplete:permitted('booking.complete'),ctx};
}
export function bookingItemActions(){return [];}
