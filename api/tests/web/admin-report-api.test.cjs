const {test}=require('node:test'),assert=require('node:assert/strict'),{harness,envelope,settle}=require('../backend/web-auth-harness.cjs');
test('Admin name lookup adapter encodes literal search, selected profile and branch parent without forwarding extra fields',async()=>{
 const h=harness();h.setSession(envelope());
 const pending=h.api.adminReportsApi.options('branches',{search:'Quận 3 & 10%',selectedId:'selected',businessId:'parent',page:2,actorId:'forbidden'});
 await settle();const url=new URL(h.calls[0].url);
 assert.equal(url.pathname,'/api/v1/reports/admin/options/branches');
 assert.deepEqual(Object.fromEntries(url.searchParams),{search:'Quận 3 & 10%',selectedId:'selected',businessId:'parent',page:'2',limit:'20'});
 h.reply(0,200,{items:[]});await pending;
 for(const kind of ['categories','../users','constructor'])assert.throws(()=>h.api.adminReportsApi.options(kind));
 assert.equal(h.calls.length,1);
});
test('Admin reporting adapters preserve exact purchased-label/customer-profile/offset filters and separate current-catalog DTOs with whitelisted groups',async()=>{
 const h=harness();h.setSession(envelope());const filters={businessId:'b/x',branchId:'r/x',categoryId:'c/x',categoryName:'TEST ONLY e\u0301 + / exact',customerId:'CUSTOMER-PROFILE/x',status:'CANCELLED',from:'2068-03-01T00:00:00.001+07:00',to:'2068-04-01T00:00:00.001+07:00',period:'week',page:2,limit:1,actorId:'not-allowed',revenue:true,userId:'not-a-customer-profile'};
 const common={businessId:filters.businessId,branchId:filters.branchId,categoryId:filters.categoryId,categoryName:filters.categoryName,page:'2',limit:'1'},booking={...common,from:filters.from,to:filters.to,customerId:filters.customerId,status:'CANCELLED',period:'week'},cases=[[()=>h.api.adminReportsApi.overview(filters),'/reports/admin-dashboard',booking],[()=>h.api.adminReportsApi.bookings(filters),'/reports/admin/bookings',booking],...['categories','businesses','branches','customers'].map(kind=>[()=>h.api.adminReportsApi.groups(kind,filters),'/reports/admin/bookings-by-'+kind,booking]),[()=>h.api.adminReportsApi.catalog(filters),'/reports/admin/category-businesses',common],[()=>h.api.adminReportsApi.catalogBusinesses(filters),'/reports/admin/category-businesses/list',common]];
 for(const [op,path,query]of cases){const pending=op();await settle();const i=h.calls.length-1,c=h.calls[i],u=new URL(c.url);assert.equal(u.pathname,'/api/v1'+path);assert.equal(c.config.method??'GET','GET');assert.deepEqual(Object.fromEntries(u.searchParams),query);const response={items:[{id:filters.categoryName,name:filters.categoryName,bookingCount:3,itemCount:6}],total:1,platform:{users:{total:10}},totals:{bookingCount:3,itemCount:7}};h.reply(i,200,response);assert.deepEqual(JSON.parse(JSON.stringify(await pending)),response);}for(const kind of ['constructor','__proto__','categories/x','staff','revenue'])assert.throws(()=>h.api.adminReportsApi.groups(kind,filters),/Nhóm báo cáo/);assert.equal(h.calls.length,cases.length);
 const pending=h.api.adminReportsApi.bookings({from:filters.from,to:filters.to});await settle();assert.deepEqual(Object.fromEntries(new URL(h.calls[8].url).searchParams),{page:'1',limit:'20',from:filters.from,to:filters.to,period:'day'});h.reply(8,200,{items:[]});await pending;
});
