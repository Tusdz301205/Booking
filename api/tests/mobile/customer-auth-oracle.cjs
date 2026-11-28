// Fail closed: the unauthenticated bootstrap permits only the anonymous calls
// this mounted shell is expected to make. Unknown routes are not proof of Guest.
const uuid='[0-9a-f-]{36}',publicGet=new RegExp('^/api/v1/(?:services(?:/categories|/'+uuid+')?|branches/'+uuid+'|business/'+uuid+'/detail|combos(?:/'+uuid+')?|locations/(?:provinces|districts)|media/(?:public/'+uuid+'|gallery/public/(?:branch|service|staff)/'+uuid+'))$');
function isPrivateRequest(row){
 if(!row||row.bearer!==false||typeof row.path!=='string')return true;
 if(row.method==='GET')return !publicGet.test(row.path);
 return !(row.method==='POST'&&['/api/v1/auth/login','/api/v1/auth/register','/api/v1/auth/forgot-password','/api/v1/auth/reset-password'].includes(row.path));
}
module.exports={isPrivateRequest};
