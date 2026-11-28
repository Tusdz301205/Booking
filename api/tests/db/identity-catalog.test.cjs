const {seed}=require('./fixtures.cjs');
const test=fn=>async h=>h.transaction(async c=>{const f=await seed(c,h);await fn(c,f,h);});
module.exports={
  'four valid role shapes are accepted':test(async(c,f,{assert})=>{assert.equal((await c.query('SELECT count(*)::int AS n FROM user_roles WHERE user_id=ANY($1::uuid[])',[Object.values(f.users).map(u=>u.id)])).rows[0].n,6);}),
  'NULL global scope still rejects duplicate role grant':test(async(c,f,h)=>{await h.rejects(c,()=>h.insert(c,'user_roles',{id:h.randomUUID(),user_id:f.users.admin.id,role_id:f.roles.PLATFORM_ADMIN.id}),'23505','user_roles_global_scope_unique');}),
  'owner cannot carry branch scope':test(async(c,f,h)=>{await h.rejects(c,()=>h.insert(c,'user_roles',{id:h.randomUUID(),user_id:f.users.ownerA.id,role_id:f.roles.BUSINESS_OWNER.id,business_id:f.businessA.id,branch_id:f.branchA.id}),'23514','mvp48_role_scope');}),
  'owner cannot receive a grant for another owners business':test(async(c,f,h)=>{await h.rejects(c,()=>h.insert(c,'user_roles',{id:h.randomUUID(),user_id:f.users.ownerA.id,role_id:f.roles.BUSINESS_OWNER.id,business_id:f.businessB.id}),'23514','mvp48_owner_grant');}),
  'receptionist branch and business must agree':test(async(c,f,h)=>{await h.rejects(c,()=>h.insert(c,'user_roles',{id:h.randomUUID(),user_id:f.users.reception.id,role_id:f.roles.RECEPTIONIST.id,business_id:f.businessA.id,branch_id:f.branchB.id}),'23514','mvp48_role_scope');}),
  'Customer grant must remain global':test(async(c,f,h)=>{await h.rejects(c,()=>h.insert(c,'user_roles',{id:h.randomUUID(),user_id:f.users.customerA.id,role_id:f.roles.CUSTOMER.id,business_id:f.businessA.id}),'23514','mvp48_role_scope');}),
  'Customer cannot acquire an operational role':test(async(c,f,h)=>{await h.rejects(c,()=>h.insert(c,'user_roles',{id:h.randomUUID(),user_id:f.users.customerA.id,role_id:f.roles.PLATFORM_ADMIN.id}),'23514','mvp48_account_separation');}),
  'Customer and Owner profiles cannot share an account':test(async(c,f,h)=>{await h.rejects(c,()=>h.insert(c,'customer_profiles',{id:h.randomUUID(),user_id:f.users.ownerA.id}),'23514','mvp48_account_separation');}),
  'profile account identity cannot transfer ownership indirectly':test(async(c,f,h)=>{await h.rejects(c,()=>c.query('UPDATE business_owner_profiles SET user_id=$1 WHERE id=$2',[f.users.reception.id,f.owners.A.id]),'23514','mvp48_scope_immutable');}),
  'operational account cannot add a Customer profile to bypass separation':test(async(c,f,h)=>{await h.rejects(c,()=>h.insert(c,'customer_profiles',{id:h.randomUUID(),user_id:f.users.admin.id}),'23514','mvp48_account_separation');}),
  'updating the sole Customer grant cannot bypass profile separation':test(async(c,f,h)=>{await h.rejects(c,()=>c.query('UPDATE user_roles SET role_id=$1 WHERE user_id=$2',[f.roles.PLATFORM_ADMIN.id,f.users.customerA.id]),'23514','mvp48_account_separation');}),
  'unscoped Owner onboarding profile cannot acquire Customer role':test(async(c,f,h)=>{await c.query('DELETE FROM user_roles WHERE user_id=$1',[f.users.ownerA.id]);await h.rejects(c,()=>h.insert(c,'user_roles',{id:h.randomUUID(),user_id:f.users.ownerA.id,role_id:f.roles.CUSTOMER.id}),'23514','mvp48_account_separation');}),
  'Service category cannot cross tenant':test(async(c,f,h)=>{await h.rejects(c,()=>h.insert(c,'services',{id:h.randomUUID(),name:'TEST ONLY invalid',price:'100.00',duration_minutes:30,branch_id:f.branchA.id,category_id:f.categoryB.id}),'23514','mvp48_service_tenant');}),
  'active staff qualification cannot cross branch':test(async(c,f,h)=>{await h.rejects(c,()=>h.insert(c,'staff_services',{staff_id:f.staffA.id,service_id:f.serviceB.id}),'23514','mvp48_staff_qualification');}),
  'Combo component cannot cross branch':test(async(c,f,h)=>{await h.rejects(c,()=>h.insert(c,'combo_services',{combo_id:f.comboA.id,service_id:f.serviceB.id,sort_order:0,quantity:1}),'23514','mvp48_combo_branch');}),
  'Combo variant must belong to its Service':test(async(c,f,h)=>{await h.rejects(c,()=>h.insert(c,'combo_services',{combo_id:f.comboA.id,service_id:f.serviceA.id,variant_id:f.variantB.id,sort_order:0,quantity:1}),'23514','mvp48_variant_service');}),
  'resource scope cannot be reparented to bypass FK joins':test(async(c,f,h)=>{await h.rejects(c,()=>c.query('UPDATE services SET branch_id=$1 WHERE id=$2',[f.branchB.id,f.serviceA.id]),'23514','mvp48_scope_immutable');}),
  'prices and duration must be valid':test(async(c,f,h)=>{await h.rejects(c,()=>c.query('UPDATE services SET price=-1 WHERE id=$1',[f.serviceA.id]),'23514','service_price_duration');await h.rejects(c,()=>c.query('UPDATE service_variants SET duration_minutes=0 WHERE id=$1',[f.variantA.id]),'23514','variant_price_duration');}),
  'weekly branch hours reject missing or reversed minutes':test(async(c,f,h)=>{await h.rejects(c,()=>h.insert(c,'branch_working_hours',{id:h.randomUUID(),branch_id:f.branchA.id,day_of_week:1}),'23514','branch_hours_shape');await h.rejects(c,()=>h.insert(c,'branch_working_hours',{id:h.randomUUID(),branch_id:f.branchA.id,day_of_week:7,open_minute:600,close_minute:500}),'23514','branch_hours_shape');}),
  'special opening requires valid explicit override times':test(async(c,f,h)=>{await h.rejects(c,()=>h.insert(c,'branch_holidays',{id:h.randomUUID(),branch_id:f.branchA.id,date:'2050-01-01',mode:'OVERRIDE'}),'23514','holiday_hours_shape');await h.insert(c,'branch_holidays',{id:h.randomUUID(),branch_id:f.branchA.id,date:'2050-01-01',mode:'OVERRIDE',open_minute:540,close_minute:1020});}),
  'staff split shifts accept adjacency but reject overlaps and off-day conflicts':test(async(c,f,h)=>{
    const hours=(start,end,day=1,off=false)=>h.insert(c,'staff_working_hours',{id:h.randomUUID(),staff_id:f.staffA.id,day_of_week:day,start_minute:start,end_minute:end,is_off:off});
    await hours(540,720);await hours(720,1020);
    await h.rejects(c,()=>hours(600,750),'23P01','staff_hours_no_overlap');await hours(null,null,2,true);
    await h.rejects(c,()=>hours(600,750,2),'23P01','staff_hours_no_overlap');
  }),
  'time off overlaps reject only for the same staff':test(async(c,f,h)=>{
    const leave=staff=>h.insert(c,'staff_time_offs',{id:h.randomUUID(),staff_id:staff,starts_at:'2050-01-01T02:00:00Z',ends_at:'2050-01-01T03:00:00Z'});
    await leave(f.staffA.id);await leave(f.staffA2.id);await h.rejects(c,()=>leave(f.staffA.id),'23P01','staff_time_off_no_overlap');
  }),
  'invalid booking policy ranges reject':test(async(c,f,h)=>{await h.rejects(c,()=>h.insert(c,'branch_booking_policies',{id:h.randomUUID(),branch_id:f.branchA.id,pending_hold_minutes:0}),'23514','booking_policy_ranges');}),
};
