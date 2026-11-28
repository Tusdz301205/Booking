const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto'),root=path.resolve(__dirname,'../..');
exports.loadFixture=()=>JSON.parse(fs.readFileSync(path.join(root,'.local/mvp48/web-browser-fixture.json'),'utf8').replace(/^\uFEFF/,''));
exports.customerApi=async fixture=>{
 if(!fixture.scope.includes('mvp48_api_preview_20261016a'))throw Error('Dedicated NEW preview required');const login=await fetch('http://127.0.0.1:3000/api/v1/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:fixture.customer.email,password:fixture.password,workspace:'CUSTOMER'})});if(!login.ok)throw Error('Synthetic Customer login failed: '+login.status);const token=(await login.json()).accessToken;
 return async(path,method='GET',body)=>{const r=await fetch('http://127.0.0.1:3000/api/v1/'+path,{method,headers:{authorization:'Bearer '+token,...(body?{'content-type':'application/json'}:{}),...(method==='POST'?{'idempotency-key':'test-key-'+randomUUID()}:{})},...(body?{body:JSON.stringify(body)}:{})});if(!r.ok)throw Error('Synthetic Customer '+method+' '+path+' failed '+r.status+': '+await r.text());return r.json();};
};
