// Actual Owner/Customer API setup on the dedicated NEW preview only.
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto'),{login,request}=require('./admin-browser-fixtures.cjs'),root=path.resolve(__dirname,'../..'),file=path.join(root,'.local/mvp48/admin-report-browser-fixture.json');
async function book(token,body,key){const r=await fetch('http://127.0.0.1:3000/api/v1/bookings',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json','idempotency-key':key},body:JSON.stringify(body)});if(!r.ok)throw Error('Actual synthetic report booking failed '+r.status+': '+await r.text());return r.json();}
exports.create=async f=>{
 if(!f.scope.includes('mvp48_api_preview_20261016a'))throw Error('Dedicated NEW preview required');
 const owner=(await login(f)).accessToken,customer=await request(null,'auth/login','POST',{email:f.customer.email,password:f.password,workspace:'CUSTOMER',refreshTokenTransport:'BODY'}),token=customer.accessToken;
 let data=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null;
 const save=()=>fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n');
 if(!data||data.branchA!==f.branchId){
   const approvals=JSON.parse(fs.readFileSync(path.join(root,'.local/mvp48/admin-browser-fixture.json'),'utf8')),businessB=approvals.businesses[0].business.id,branches=await request(owner,'branches/business/'+businessB+'/manage'),branchB=branches.items.find(b=>b.status==='APPROVED');if(!branchB)throw Error('Prior actual approved second HCMC Branch required');
   const tag=randomUUID().slice(0,8),day=new Date(Date.now()+4*86400000+7*3600000).toISOString().slice(0,10);
   data={scope:'TEST ONLY real Owner API catalog and Customer booking prerequisites, no Mobile UI acceptance',tag,day,businessA:f.businessId,branchA:f.branchId,businessB,branchB:branchB.id,catalog:[],bookings:[],renamed:false};save();
 }
 for(const [index,[businessId,branchId]]of [[data.businessA,data.branchA],[data.businessB,data.branchB]].entries()){
   if(data.catalog[index])continue;
   const categories=[],services=[];
   for(let n=0;n<(index===0?6:1);n++){
     const category=await request(owner,'services/categories/business/'+businessId,'POST',{name:'TEST ONLY Report '+data.tag+' + e\u0301 '+n,slug:'test-report-'+data.tag+'-'+index+'-'+n});categories.push(category);
     services.push(await request(owner,'services/branch/'+branchId,'POST',{categoryId:category.id,name:'TEST ONLY Report service '+data.tag+' '+index+' '+n,price:'10',durationMinutes:5}));
   }
   const staff=await request(owner,'staff/branch/'+branchId,'POST',{name:'TEST ONLY Report staff '+data.tag+' '+index,isBookable:true});
   for(const service of services)await request(owner,'staff/'+staff.id+'/services/'+service.id,'PUT',{});
   await request(owner,'staff/'+staff.id+'/working-hours','PUT',{days:Array.from({length:7},(_,dayOfWeek)=>({dayOfWeek,isOff:false,intervals:[{startTime:'00:00',endTime:'24:00'}]}))});
   if(index===1)await request(owner,'branches/'+branchId+'/working-hours','PUT',{days:Array.from({length:7},(_,dayOfWeek)=>({dayOfWeek,isOff:false,openTime:'00:00',closeTime:'24:00'}))});
   data.catalog[index]={categories,services,staff};save();
 }
 for(let n=0;n<22;n++){
   let row=data.bookings[n];
   if(!row){const foreign=n===21,c=data.catalog[foreign?1:0],hour=foreign?'14':'10',selections=n===0?c.services.map((service,i)=>({serviceId:service.id,quantity:i===0?2:1,staffId:c.staff.id})):[{serviceId:c.services[0].id,quantity:foreign?3:1,staffId:c.staff.id}];
     const receipt=await book(token,{branchId:foreign?data.branchB:data.branchA,startAt:data.day+'T'+hour+':00:00+07:00',selections,contact:{name:'TEST ONLY report customer',phone:'0000000000'}},'test-admin-report-'+data.tag+'-'+n);
     row=await request(token,'bookings/'+receipt.id);data.bookings[n]=row;save();
   }
   if(n<21&&row.status!=='CANCELLED'){row=await request(owner,'bookings/'+row.id+'/cancel','POST',{expectedVersion:row.version,reason:'TEST ONLY report cancelled history fixture'});data.bookings[n]={...data.bookings[n],...row,status:'CANCELLED'};save();}
   if(n===21&&row.status!=='CONFIRMED'){row=await request(owner,'bookings/'+row.id+'/status','PATCH',{expectedVersion:row.version,status:'CONFIRMED'});data.bookings[n]={...data.bookings[n],...row,status:'CONFIRMED'};save();}
 }
 return {data,ownerToken:owner,save};
};
