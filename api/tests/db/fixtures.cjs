// Synthetic SQL fixtures only. No passwords work and no real salon/customer data is used.
exports.seed = async (c,h) => {
  const {insert,randomUUID}=h, f={};
  f.users={};f.roles={};f.customers={};f.owners={};
  for(const name of ['ownerA','ownerB','customerA','customerB','admin','reception'])f.users[name]=await insert(c,'users',{id:randomUUID(),email:randomUUID()+'@example.invalid',password_hash:'TEST-ONLY-NOT-A-LOGIN',full_name:'TEST ONLY '+name});
  for(const code of ['CUSTOMER','BUSINESS_OWNER','RECEPTIONIST','PLATFORM_ADMIN']){
    const found=(await c.query('SELECT * FROM roles WHERE code=$1',[code])).rows[0];
    f.roles[code]=found??await insert(c,'roles',{id:randomUUID(),code,name:'TEST ONLY '+code});
  }
  for(const suffix of ['A','B']){
    f.customers[suffix]=await insert(c,'customer_profiles',{id:randomUUID(),user_id:f.users['customer'+suffix].id});
    f.owners[suffix]=await insert(c,'business_owner_profiles',{id:randomUUID(),user_id:f.users['owner'+suffix].id});
    f['business'+suffix]=await insert(c,'businesses',{id:randomUUID(),name:'TEST ONLY tenant '+suffix,slug:'test-only-'+randomUUID(),owner_id:f.owners[suffix].id,status:'APPROVED',reviewed_by_id:f.users.admin.id,reviewed_at:new Date()});
    f['branch'+suffix]=await insert(c,'branches',{id:randomUUID(),name:'TEST ONLY branch '+suffix,address:'SYNTHETIC TEST ADDRESS',business_id:f['business'+suffix].id,status:'APPROVED',reviewed_by_id:f.users.admin.id,reviewed_at:new Date()});
    f['category'+suffix]=await insert(c,'service_categories',{id:randomUUID(),name:'TEST ONLY category',slug:'test-only',business_id:f['business'+suffix].id});
    f['service'+suffix]=await insert(c,'services',{id:randomUUID(),name:'TEST ONLY service',price:'100.00',duration_minutes:30,branch_id:f['branch'+suffix].id,category_id:f['category'+suffix].id});
    f['variant'+suffix]=await insert(c,'service_variants',{id:randomUUID(),name:'TEST ONLY variant',code:'test-only',price:'120.00',duration_minutes:45,service_id:f['service'+suffix].id});
    f['staff'+suffix]=await insert(c,'staff_profiles',{id:randomUUID(),name:'TEST ONLY staff',branch_id:f['branch'+suffix].id,is_bookable:true});
    await insert(c,'staff_services',{staff_id:f['staff'+suffix].id,service_id:f['service'+suffix].id});
    await insert(c,'user_roles',{id:randomUUID(),user_id:f.users['owner'+suffix].id,role_id:f.roles.BUSINESS_OWNER.id,business_id:f['business'+suffix].id});
    await insert(c,'user_roles',{id:randomUUID(),user_id:f.users['customer'+suffix].id,role_id:f.roles.CUSTOMER.id});
  }
  f.staffA2=await insert(c,'staff_profiles',{id:randomUUID(),name:'TEST ONLY second staff',branch_id:f.branchA.id,is_bookable:true});
  await insert(c,'staff_services',{staff_id:f.staffA2.id,service_id:f.serviceA.id});
  await insert(c,'user_roles',{id:randomUUID(),user_id:f.users.admin.id,role_id:f.roles.PLATFORM_ADMIN.id});
  await insert(c,'user_roles',{id:randomUUID(),user_id:f.users.reception.id,role_id:f.roles.RECEPTIONIST.id,business_id:f.businessA.id,branch_id:f.branchA.id});
  f.comboA=await insert(c,'combos',{id:randomUUID(),name:'TEST ONLY combo',price:'180.00',branch_id:f.branchA.id});
  return f;
};
