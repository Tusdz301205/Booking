const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),{load,web,find}=require('./presentation-harness.cjs');
test('Customer return URL keeps booking intent but rejects other workspaces and remote URLs',async()=>{
 const {sessionReturnPath}=await import(require('node:url').pathToFileURL(require('../workspace.cjs').webPath("src/utils/registrationIntent.js")).href),user={sessionType:'customer'};
 for(const from of ['/customer/book?serviceId=test','/customer/bookings?page=2'])assert.equal(sessionReturnPath(user,{state:{from}}),from);
 for(const from of ['/salon/services','/admin','//evil.invalid','https://evil.invalid','/customer/unknown','/customer/bookings/../../admin'])assert.equal(sessionReturnPath(user,{state:{from}}),'/customer/bookings');
});
test('Customer registration sends CUSTOMER and returns to selected booking, preserving Owner registration separately',async()=>{
 const values=[],refs=[],effects=[],calls=[],routes=[],state={user:null,isAuthenticated:()=>false,register:async body=>{calls.push(body);return state.user={id:'test',sessionId:'test',workspace:'CUSTOMER',sessionType:'customer'};}};let i=0,j=0;
 const {RegisterScreen}=await load(path.join(web,'src/pages/Login/RegisterScreen.jsx'),{state,reactOverrides:{useState:x=>{const n=i++;if(!(n in values))values[n]=x;return[values[n],v=>values[n]=typeof v==='function'?v(values[n]):v];},useRef:x=>refs[j++]??(refs[j-1]={current:x}),useEffect:f=>effects.push(f),useMemo:f=>f()},routerOverrides:{useNavigate:()=>p=>routes.push(p),useLocation:()=>({pathname:'/register/customer',search:'?from=%2Fcustomer%2Fbook%3FserviceId%3Dtest'})},toast:{success(){}}});
 RegisterScreen({accountType:"CUSTOMER"});effects.forEach(f=>f());values[0]={fullName:'Test Customer',email:'test@example.invalid',password:'abcdefghij',confirmPassword:'abcdefghij',terms:true};i=0;j=0;const tree=RegisterScreen({accountType:"CUSTOMER"});await find(tree,n=>n.type==='form').props.onSubmit({preventDefault(){}});assert.equal(calls.length,1);assert.equal(calls[0].accountType,'CUSTOMER');assert.equal(routes[0],'/customer/book?serviceId=test');
});

test('Customer account type is explicit route configuration and management signup keeps management return intent',async()=>{
 const {AppRoutes}=await load(path.join(web,'src/App.jsx'));assert.equal(find(AppRoutes(),n=>n.props?.path==='/register/customer').props.element.props.accountType,'CUSTOMER');
 for(const [from,expected]of [['/customer/book?serviceId=test','/register/customer?from='],['/salon/services','/register?from='],['/salon/appointments','/register?from='],['/REGISTER/BUSINESS/?campaign=test','/REGISTER/BUSINESS/?campaign=test'],['/register?from=/salon/services','/register?from=']]){
  const {LoginScreen}=await load(path.join(web,'src/pages/Login/LoginScreen.jsx'),{state:{user:null,isAuthenticated:()=>false},reactOverrides:{useState:x=>[x,()=>{}],useEffect(){}},routerOverrides:{useLocation:()=>({search:'?from='+encodeURIComponent(from)}),useNavigate:()=>()=>{}}});assert.ok(find(LoginScreen(),n=>typeof n.props?.to==='string'&&n.props.to.startsWith(expected)));
 }
});
