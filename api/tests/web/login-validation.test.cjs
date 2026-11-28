const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),{load,web,webRequire,find}=require('./presentation-harness.cjs');
async function loginHarness(email,password,login=async()=>({sessionType:'customer'})) {
 const values=[email,password,false,'',{}],calls=[],focus=[];let cursor=0;
 const {LoginScreen}=await load(path.join(web,'src/pages/Login/LoginScreen.jsx'),{state:{user:null,isAuthenticated:()=>false,login:async(...args)=>{calls.push(['login',...args]);return login(...args);},logout:async()=>{}},reactOverrides:{useEffect(){},useState:initial=>{const index=cursor++;if(!(index in values))values[index]=initial;return[values[index],next=>{values[index]=typeof next==='function'?next(values[index]):next;}];}},routerOverrides:{useLocation:()=>({pathname:'/login',search:''}),useNavigate:()=>to=>calls.push(['navigate',to])},toast:{success(){}}});
 const render=()=>{cursor=0;return LoginScreen();},submit=async()=>find(render(),n=>n.type==='form').props.onSubmit({preventDefault(){},currentTarget:{elements:{namedItem:id=>({focus:()=>focus.push(id)})}}});
 return {values,calls,focus,render,submit};
}
test('blank/malformed login fields are described inline, focus the first invalid field and never call authentication',async()=>{
 for(const [email,password,key,expected]of [['','','email','Nhập địa chỉ email'],['sai-email','abcdef','email','email hợp lệ'],['a@b.invalid','','password','Nhập mật khẩu'],['a@b.invalid','123','password','ít nhất 6']]){
  const h=await loginHarness(email,password);await h.submit();assert.equal(h.calls.length,0);assert.equal(h.values[2],false);assert.match(h.values[4][key],new RegExp(expected));assert.equal(h.focus[0],'login-'+key);
  const field=find(h.render(),n=>n.props?.id==='login-'+key);assert.equal(field.props.error,h.values[4][key]);
  const {renderToStaticMarkup}=webRequire('react-dom/server'),html=renderToStaticMarkup(field);assert.ok(html.includes('aria-invalid="true"'));assert.ok(html.includes('aria-describedby="login-'+key+'-error"'));assert.ok(html.includes('id="login-'+key+'-error"'));
 }
});
test('correcting a login field clears its inline error, permits a normalized login and retains server failures separately',async()=>{
 const h=await loginHarness('','abcdef');await h.submit();find(h.render(),n=>n.props?.id==='login-email').props.children.props.onChange({target:{value:'  an@example.invalid  '}});assert.equal(h.values[4].email,undefined);await h.submit();assert.deepEqual(h.calls[0],['login','an@example.invalid','abcdef']);assert.deepEqual(h.calls[1],['navigate','/customer/bookings']);
 const failed=await loginHarness('an@example.invalid','abcdef',async()=>{throw Error('Không kết nối được máy chủ.');});await failed.submit();assert.equal(failed.values[3],'Không kết nối được máy chủ.');assert.equal(Object.keys(failed.values[4]).length,0);assert.equal(failed.calls.length,1);assert.equal(failed.values[2],false);
});
