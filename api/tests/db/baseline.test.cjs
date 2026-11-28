module.exports = {
  async 'current application tables match Prisma with no legacy active tables'({assert,connect,root}) {
    const fs=require('node:fs'),path=require('node:path');
    const schema=fs.readFileSync(path.join(root,'prisma/schema.prisma'),'utf8');
    const expected=[...schema.matchAll(/@@map\("([^"]+)"\)/g)].map(x=>x[1]).sort();
    const c=await connect();try{
      const actual=(await c.query("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations' ORDER BY tablename")).rows.map(r=>r.tablename);
      assert.equal(actual.length,expected.length);assert.deepEqual(actual,expected);
    }finally{await c.end();}
  },
  async 'current foreign keys and model primary keys are deployed'({assert,connect,root}) {
    const c=await connect();try{
      const rows=(await c.query("SELECT contype,count(*)::int AS n FROM pg_constraint WHERE connamespace='public'::regnamespace AND contype IN ('f','p') GROUP BY contype")).rows;
      const counts=Object.fromEntries(rows.map(r=>[r.contype,r.n]));const schema=require('node:fs').readFileSync(require('node:path').join(root,'prisma/schema.prisma'),'utf8');const models=[...schema.matchAll(/^model /gm)].length;const relations=[...schema.matchAll(/@relation\([^\n]*fields:/g)].length;assert.equal(counts.f,relations);assert.equal(counts.p,models+1); // Includes migration-history PK.
    }finally{await c.end();}
  },
  async 'original indexes retain unique equivalents and current enums match Prisma'({assert,connect,root}) {
    const fs=require('node:fs'),path=require('node:path');
    const sql=fs.readFileSync(path.join(root,'prisma/migrations/202610160001_initial48/migration.sql'),'utf8');
    const expected=[...sql.matchAll(/CREATE (?:UNIQUE )?INDEX "([^"]+)"/g)].map(x=>x[1]);
    const c=await connect();try{
      const actual=new Set((await c.query("SELECT indexname FROM pg_indexes WHERE schemaname='public'")).rows.map(r=>r.indexname));
      assert.equal(expected.length,205);const replacements=new Map([["customer_profiles_user_id_idx","customer_profiles_user_id_key"],["business_owner_profiles_user_id_idx","business_owner_profiles_user_id_key"],["branch_booking_policies_branch_id_idx","branch_booking_policies_branch_id_key"],["booking_contacts_booking_id_idx","booking_contacts_booking_id_key"],["reviews_booking_id_idx","reviews_booking_id_key"],["review_service_ratings_booking_service_id_idx","review_service_ratings_booking_service_id_key"],["notification_outboxs_notification_id_idx","notification_outboxs_notification_id_key"],["booking_violation_events_source_request_id_idx","booking_violation_events_source_request_id_key"],["customer_booking_policies_trigger_event_id_idx","customer_booking_policies_trigger_event_id_key"]]);for(const name of expected)assert.ok(actual.has(replacements.get(name)||name),'Missing required index '+name);
      const enums=(await c.query("SELECT typname FROM pg_type WHERE typnamespace='public'::regnamespace AND typtype='e' ORDER BY typname")).rows.map(row=>row.typname);
      const schemaEnums=[...fs.readFileSync(path.join(root,'prisma/schema.prisma'),'utf8').matchAll(/^enum (\w+) \{/gm)].map(match=>match[1]).sort();assert.equal(enums.length,schemaEnums.length);assert.deepEqual(enums,schemaEnums);
    }finally{await c.end();}
  },
  async 'FK rejects a Service referencing nonexistent Branch'({transaction,insert,rejects,randomUUID}) {
    await transaction(async c=>{await rejects(c,()=>insert(c,'services',{id:randomUUID(),name:'TEST ONLY invalid FK',price:'100.00',duration_minutes:30,branch_id:randomUUID(),category_id:randomUUID()}),'23503');});
  },
  async 'User email uniqueness is enforced'({transaction,insert,rejects,randomUUID}) {
    await transaction(async c=>{
      const fields={email:'baseline-test-only@example.invalid',password_hash:'TEST-ONLY-NOT-A-LOGIN',full_name:'TEST ONLY'};
      await insert(c,'users',{id:randomUUID(),...fields});
      await rejects(c,()=>insert(c,'users',{id:randomUUID(),...fields}),'23505');
    });
  },
  async 'transaction rollback leaves no synthetic User'({assert,transaction,insert,randomUUID,connect}) {
    const id=randomUUID();await transaction(c=>insert(c,'users',{id,email:id+'@example.invalid',password_hash:'TEST-ONLY-NOT-A-LOGIN',full_name:'TEST ONLY rollback'}));
    const c=await connect();try{assert.equal((await c.query('SELECT 1 FROM users WHERE id=$1',[id])).rowCount,0);}finally{await c.end();}
  },
};
