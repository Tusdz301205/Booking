export const BUSINESS_REGISTRATION_PATH='/register/business';
export function registrationReturnPath(location){
  const query=new URLSearchParams(location?.search||'').get('from'),candidate=query||location?.state?.from;
  if(typeof candidate!=='string'||!/^\/(?!\/)/.test(candidate)||/[\\\u0000-\u001f]/.test(candidate))return null;
  const url=new URL(candidate,'https://beautybook.invalid');return url.pathname+url.search+url.hash;
}
export function businessRegistrationTarget(sessionType){return sessionType==='salon'?'/salon/onboarding':null;}
export function sessionHome(user){return user?.sessionType==='admin'?'/admin':user?.sessionType==='salon'?(user.onboardingRequired?'/salon/onboarding':'/salon'):user?.sessionType==='customer'?'/customer/bookings':'/login';}
const workspacePaths={
  customer:new Set(['book','bookings','recurring','profile','saved','offers','notifications','messages','wallet']),
  salon:new Set(['','stats','onboarding','profile','services','staff','combos','promotions','appointments','change-requests','media','notifications','reviews','account','messages','hours']),
  admin:new Set(['','reports','appointments','salons','users','profile','notifications','finance']),
};
const targetId='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const workspaceTargets={salon:new RegExp('^staff/'+targetId+'$','i'),admin:new RegExp('^(?:users|businesses|branches)/'+targetId+'$','i')};
export function sessionReturnPath(user,location){
  const candidate=registrationReturnPath(location);
  if(user?.sessionType==='salon'&&user.onboardingRequired)return '/salon/onboarding';
  if(!candidate)return sessionHome(user);
  const zone=user?.sessionType,base='/'+zone,path=new URL(candidate,'https://beautybook.invalid').pathname.replace(/\/$/,'');
  if(zone==='customer'&&((path===''&&new URL(candidate,'https://beautybook.invalid').pathname==='/')||path==='/explore'||new RegExp('^/explore/(?:services|branches|businesses|staff)/'+targetId+'$','i').test(path)))return candidate;
  const relative=path===base?'':path.startsWith(base+'/')?path.slice(base.length+1):null;
  if(relative!==null&&Object.hasOwn(workspacePaths,zone)&&(workspacePaths[zone].has(relative)||workspaceTargets[zone]?.test(relative)))return candidate;
  return sessionHome(user);
}
