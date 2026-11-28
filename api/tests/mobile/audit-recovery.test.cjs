const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{randomUUID}=require('node:crypto');
const mobile=require('../workspace.cjs').mobileRoot,source=process.env.MOBILE_AUDIT_SOURCE_ROOT||mobile;
const ts=require(path.join(mobile,'node_modules/typescript'));
const plain=value=>JSON.parse(JSON.stringify(value)),settle=()=>new Promise(resolve=>setImmediate(resolve));
function transpile(file,require,globals={}){const output=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,module={exports:{}};vm.runInNewContext(output,{module,exports:module.exports,require,console,...globals},{filename:file});return module.exports;}
const {ApiError}=transpile(path.join(mobile,'src/utils/requestError.ts'),()=>{throw Error('Unexpected import');});
function apiHarness(){const calls=[],lease={generation:1,userId:null,sessionId:null};let current=true;
 const api=transpile(path.join(source,'src/api/auth.ts'),id=>id==='../utils/requestError'?{ApiError}:id==='../utils/customerSession'?{CustomerSessionError:Error}:id==='./client'?{
  captureApiSession:()=>lease,assertApiSessionCurrent:()=>{if(!current)throw Error('stale');},
  credentialRequest:(route,init,suppliedLease)=>{if(!current||suppliedLease!==lease)return Promise.reject(Error('stale'));return new Promise((resolve,reject)=>calls.push({route,init,resolve,reject,lease:suppliedLease}));},
 }:(()=>{throw Error('Unexpected import '+id);})()).authApi;
 return {api,calls,lease,setStale:()=>{current=false;},body:i=>JSON.parse(calls[i].init.body)};
}
test('Mobile OTP adapters use existing API endpoints, validate acknowledgements and retain legacy link reset',async()=>{
 const h=apiHarness(),id=randomUUID(),request=h.api.requestRecoveryCode(' TEST@EXAMPLE.INVALID ');assert.equal(h.calls[0].route,'/auth/forgot-password/code');assert.deepEqual(h.body(0),{email:'test@example.invalid'});h.calls[0].resolve({accepted:true,requestId:id,expiresIn:600,resendAfter:60});assert.deepEqual(plain(await request),{accepted:true,requestId:id,expiresIn:600,resendAfter:60});
 const reset=h.api.resetWithCode(id,'123456','Test only password 123!');assert.equal(h.calls[1].route,'/auth/reset-password/code');assert.deepEqual(h.body(1),{requestId:id,code:'123456',newPassword:'Test only password 123!'});h.calls[1].resolve({success:true});assert.equal((await reset).success,true);
 const legacy=h.api.resetPassword('a'.repeat(64),'Test only password 123!');assert.equal(h.calls[2].route,'/auth/reset-password');h.calls[2].resolve({success:true});assert.equal((await legacy).success,true);
 for(const fn of [()=>h.api.resetWithCode('bad','123456','Test only password 123!'),()=>h.api.resetWithCode(id,'12345','Test only password 123!'),()=>h.api.resetWithCode(id,'abcdef','Test only password 123!'),()=>h.api.resetWithCode(id,'123456','short'),()=>h.api.requestRecoveryCode('bad')])await assert.rejects(fn(),error=>error.status===400);
 assert.equal(h.calls.length,3);
});
test('Mobile OTP adapters reject invalid receipts and stale-session dispatch without changing credentials',async()=>{
 for(const patch of [{accepted:false},{requestId:'bad'},{expiresIn:0},{expiresIn:Infinity},{resendAfter:601},{resendAfter:-1}]){
  const h=apiHarness(),pending=h.api.requestRecoveryCode('test@example.invalid');h.calls[0].resolve({accepted:true,requestId:randomUUID(),expiresIn:600,resendAfter:60,...patch});await assert.rejects(pending,error=>error.status===502);
 }
 const h=apiHarness();h.setStale();await assert.rejects(h.api.requestRecoveryCode('test@example.invalid'),/stale/);assert.equal(h.calls.length,0);
});

function screenHarness(name,params){
 const state=[],refs=[],effects=[],calls=[],navigation=[],clears=[],intervals=[];let i=0,j=0,k=0,generation=1,now=2000000000000;
 const lease=()=>({generation}),current=value=>value.generation===generation;
 const api=Object.fromEntries(['requestRecoveryCode','resetWithCode','resetPassword'].map(method=>[method,(...args)=>new Promise((resolve,reject)=>calls.push({method,args,resolve,reject}))]));
 const react={createElement:(type,props,...children)=>({type,props:{...props,children:children.length===1?children[0]:children}}),Fragment:'Fragment',useState:initial=>{const slot=i++;if(!(slot in state))state[slot]=typeof initial==='function'?initial():initial;return[state[slot],value=>{state[slot]=typeof value==='function'?value(state[slot]):value;}];},useRef:value=>{const slot=j++;return refs[slot]||(refs[slot]={current:value});},useEffect:(fn,deps=[])=>{const slot=k++,old=effects[slot];if(!old||deps.some((value,index)=>!Object.is(old.deps[index],value))){old?.cleanup?.();effects[slot]={deps,fn,pending:true};}}};
 class Clock extends Date{static now(){return now;}}
 const exports=transpile(path.join(source,`src/screens/${name}.tsx`),id=>{
  if(id==='react')return react;if(id==='react-native')return {StyleSheet:{create:x=>x}};
  if(id==='../api/auth')return {authApi:api};if(id==='../api/client')return {captureApiSession:lease,isApiSessionCurrent:current,clearApiSession:value=>{if(current(value)){clears.push(value);generation++;return true;}return false;}};
  if(id==='../utils/requestError')return {ApiError};if(id==='../components/editorialArt')return {editorial:{authRecovery:'image'}};if(id==='../theme')return {space:{lg:24}};
  if(id==='../ui')return {AppButton:'AppButton',Notice:'Notice'};
  if(id.startsWith('../components/'))return {__esModule:true,default:id.split('/').at(-1)};
  throw Error('Unexpected screen import '+id);
 },{Date:Clock,setInterval:fn=>{intervals.push(fn);return intervals.length;},clearInterval:id=>{intervals[id-1]=null;}});
 const Component=name==='ResetPasswordScreen'?exports.ResetPasswordForm:exports.default,props={route:{key:'test-route',params},navigation:{canGoBack:()=>true,goBack:()=>navigation.push(['goBack']),replace:(...args)=>navigation.push(['replace',...args]),navigate:(...args)=>navigation.push(['navigate',...args])}};
 const h={calls,navigation,clears,render(){i=j=k=0;return Component(props);},flush(){for(const effect of effects)if(effect?.pending){effect.pending=false;effect.cleanup=effect.fn();}},dispose(){for(const effect of effects)effect?.cleanup?.();},newSession(){generation++;},advance(ms){now+=ms;for(const tick of intervals)tick?.();},now:()=>now};return h;
}
function find(tree,type,key,value){if(!tree||typeof tree!=='object')return null;if(tree.type===type&&tree.props?.[key]===value)return tree;for(const child of [tree.props?.children].flat(Infinity)){const found=find(child,type,key,value);if(found)return found;}return null;}
const field=(h,label)=>find(h.render(),'AuthField','label',label),button=(h,label)=>find(h.render(),'AppButton','label',label);
const fill=(h,label,value)=>field(h,label).props.onChangeText(value);
test('Mobile forgot screen navigates to existing reset route with OTP challenge and ignores duplicate sends',async()=>{
 const h=screenHarness('ForgotPasswordScreen');h.render();h.flush();fill(h,'Email','invalid');button(h,'Gửi mã xác nhận').props.onPress();assert.equal(h.calls.length,0);
 fill(h,'Email',' TEST@EXAMPLE.INVALID ');button(h,'Gửi mã xác nhận').props.onPress();button(h,'Gửi mã xác nhận').props.onPress();assert.equal(h.calls.length,1);assert.equal(h.calls[0].method,'requestRecoveryCode');assert.equal(h.calls[0].args[0],'test@example.invalid');
 const id=randomUUID();h.calls[0].resolve({accepted:true,requestId:id,expiresIn:600,resendAfter:60});await settle();const target=h.navigation[0];assert.equal(target[0],'navigate');assert.equal(target[1],'ResetPassword');assert.deepEqual(plain(target[2]),{requestId:id,email:'test@example.invalid',expiresAt:h.now()+600000,resendAt:h.now()+60000});h.dispose();
 for(const action of ['dispose','newSession']){const stale=screenHarness('ForgotPasswordScreen');stale.render();stale.flush();fill(stale,'Email','test@example.invalid');button(stale,'Gửi mã xác nhận').props.onPress();stale[action]();stale.calls[0].resolve({accepted:true,requestId:randomUUID(),expiresIn:600,resendAfter:60});await settle();assert.equal(stale.navigation.length,0);}
});
test('Mobile code screen enforces six digits, matching password, cooldown, resend challenge and one-use completion',async()=>{
 const requestId=randomUUID(),h=screenHarness('ResetPasswordScreen',{requestId,email:'test@example.invalid',expiresAt:2000000600000,resendAt:2000000060000});h.render();h.flush();assert.equal(field(h,'Mã đặt lại mật khẩu'),null);assert.equal(button(h,'Gửi lại mã sau 60s').props.disabled,true);
 fill(h,'Mã xác nhận','12ab34');assert.equal(field(h,'Mã xác nhận').props.value,'1234');fill(h,'Mật khẩu mới','Test only password 123!');fill(h,'Xác nhận mật khẩu mới','other');button(h,'Đổi mật khẩu').props.onPress();assert.equal(h.calls.length,0);
 fill(h,'Mã xác nhận','123456');fill(h,'Xác nhận mật khẩu mới','Test only password 123!');button(h,'Đổi mật khẩu').props.onPress();button(h,'Đổi mật khẩu').props.onPress();assert.equal(h.calls.length,1);assert.equal(h.calls[0].method,'resetWithCode');assert.deepEqual(plain(h.calls[0].args.slice(0,3)),[requestId,'123456','Test only password 123!']);h.calls[0].reject(new ApiError('Invalid request',400));await settle();assert.match(find(h.render(),'Notice','tone','error').props.message,/Mã không hợp lệ/);
 h.advance(60000);button(h,'Gửi lại mã xác nhận').props.onPress();assert.equal(h.calls[1].method,'requestRecoveryCode');const next=randomUUID();h.calls[1].resolve({accepted:true,requestId:next,expiresIn:600,resendAfter:60});await settle();assert.equal(field(h,'Mã xác nhận').props.value,'');fill(h,'Mã xác nhận','654321');button(h,'Đổi mật khẩu').props.onPress();assert.equal(h.calls[2].args[0],next);h.calls[2].resolve({success:true});await settle();assert.equal(h.clears.length,1);assert.ok(find(h.render(),'AuthResult','title','Đổi mật khẩu thành công'));h.dispose();
});
test('Mobile keeps existing link reset, blocks expired OTP and discards stale reset replies',async()=>{
 const legacy=screenHarness('ResetPasswordScreen',{token:'a'.repeat(64)});legacy.render();legacy.flush();assert.equal(field(legacy,'Mã xác nhận'),null);fill(legacy,'Mật khẩu mới','Test only password 123!');fill(legacy,'Xác nhận mật khẩu mới','Test only password 123!');button(legacy,'Đổi mật khẩu').props.onPress();assert.equal(legacy.calls[0].method,'resetPassword');legacy.calls[0].resolve({success:true});await settle();assert.equal(legacy.clears.length,1);legacy.dispose();
 const expired=screenHarness('ResetPasswordScreen',{requestId:randomUUID(),email:'test@example.invalid',expiresAt:1999999999999,resendAt:0});expired.render();expired.flush();fill(expired,'Mã xác nhận','123456');fill(expired,'Mật khẩu mới','Test only password 123!');fill(expired,'Xác nhận mật khẩu mới','Test only password 123!');button(expired,'Đổi mật khẩu').props.onPress();assert.equal(expired.calls.length,0);assert.match(field(expired,'Mã xác nhận').props.error,/hết hạn/);expired.dispose();
 const stale=screenHarness('ResetPasswordScreen',{requestId:randomUUID(),email:'test@example.invalid',expiresAt:2000000600000,resendAt:0});stale.render();stale.flush();fill(stale,'Mã xác nhận','123456');fill(stale,'Mật khẩu mới','Test only password 123!');fill(stale,'Xác nhận mật khẩu mới','Test only password 123!');button(stale,'Đổi mật khẩu').props.onPress();stale.newSession();stale.calls[0].resolve({success:true});await settle();assert.equal(stale.clears.length,0);assert.equal(find(stale.render(),'AuthResult','title','Đổi mật khẩu thành công'),null);stale.dispose();
});
