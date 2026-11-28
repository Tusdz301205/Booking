const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { Client } = require('pg');
const { bookingFixture } = require('./booking-fixture.cjs');
const { legalEvidence } = require('./db-fixtures.cjs');

// Only the nonce-marked, explicitly selected disposable database is accepted.
test('Mutation authority after PostgreSQL lock waits (BUG-001/002)', {
  skip: !process.env.TEST_DATABASE_URL, timeout: 165000,
}, async t => {
  const url = new URL(process.env.TEST_DATABASE_URL), name = decodeURIComponent(url.pathname.slice(1));
  assert.match(name, /^beautybook_logic010_test_[a-z0-9_]+$/);
  assert.equal(process.env.TEST_DB_CONFIRM, name);
  assert.equal(process.env.DATABASE_URL, url.href);
  for (const key of Object.keys(process.env)) assert.ok(!/^(SMTP_|GOOGLE_|AWS_|R2_|S3_)/.test(key));
  // Satisfy storage startup validation, but prohibit every transport operation.
  Object.assign(process.env, { R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef', R2_ACCESS_KEY_ID: 'TEST_ONLY',
    R2_SECRET_ACCESS_KEY: 'TEST_ONLY', R2_BUCKET_NAME: 'test-only', R2_ENDPOINT: 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com', R2_KEY_PREFIX: 'authority-test' });
  const { S3Client } = require('@aws-sdk/client-s3'), originalSend = S3Client.prototype.send;
  S3Client.prototype.send = async () => { throw Error('External transport is forbidden'); };
  const barrier = new Client({ connectionString: url.href, query_timeout: 12000 });
  const observer = new Client({ connectionString: url.href, query_timeout: 12000 });
  await barrier.connect(); await observer.connect();
  let app;
  try {
    assert.equal((await observer.query('SELECT current_database() name')).rows[0].name, name);
    assert.match((await observer.query("SELECT shobj_description(oid,'pg_database') marker FROM pg_database WHERE datname=current_database()")).rows[0].marker, /^logic010:[a-f0-9-]{36}$/);
    require('@nestjs/common').Logger.overrideLogger(false);
    const { createApp } = await import('../../dist/main.js');
    const { PrismaService } = await import('../../dist/prisma/prisma.service.js');
    app = await createApp(); await app.listen(0, '127.0.0.1');
    const db = app.get(PrismaService).client, base = await app.getUrl();
    const call = (method, route, body, token) => fetch(base + '/api/v1/' + route, {
      method, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(18000),
    });
    const pid = (await barrier.query('SELECT pg_backend_pid() pid')).rows[0].pid;
    async function waitForBlock() {
      for (let n = 0; n < 250; n++) {
        if ((await observer.query('SELECT 1 FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid))', [pid])).rowCount) return;
        await delay(10);
      }
      assert.fail('HTTP request did not reach the real database lock barrier');
    }
    async function blocked(table, id, request, change) {
      assert.ok(['businesses', 'services', 'service_categories', 'service_variants', 'staff_profiles', 'combos', 'business_documents', 'branch_documents', 'users', 'user_sessions', 'user_roles'].includes(table));
      await barrier.query('BEGIN');
      let pending;
      try {
        await barrier.query(`SELECT id FROM ${table} WHERE id=$1::uuid FOR NO KEY UPDATE`, [id]);
        pending = request(); await waitForBlock();
        await change(); // This authority change must COMMIT before unlocking the resource.
        await barrier.query('COMMIT');
        return await pending;
      } finally { await barrier.query('ROLLBACK'); if (pending) await pending.catch(() => {}); }
    }
    const counts = async id => ({
      audit: await db.auditLog.count({ where: { businessId: id } }),
      outbox: await db.notificationOutbox.count({ where: { aggregateId: id } }),
    });
    async function authorityChange(account, kind, businessId) {
      if (kind === 'revoke') await observer.query('UPDATE user_sessions SET revoked_at=clock_timestamp() WHERE id=$1::uuid', [account.session.id]);
      if (kind === 'disable') await observer.query('UPDATE users SET is_active=false WHERE id=$1::uuid', [account.user.id]);
      if (kind === 'grant') await observer.query('DELETE FROM user_roles WHERE user_id=$1::uuid AND business_id IS NOT DISTINCT FROM $2::uuid', [account.user.id, businessId]);
      if (kind === 'expire' || kind === 'grant-expire') await delay(1600);
    }
    async function prepareExpiry(account, kind, businessId) {
      if (kind === 'expire') await db.userSession.update({ where: { id: account.session.id }, data: { expiresAt: new Date(Date.now() + 1400) } });
      if (kind === 'grant-expire') await db.userRole.updateMany({ where: { userId: account.user.id, businessId }, data: { expiresAt: new Date(Date.now() + 1400) } });
    }
    const ownerAccount = f => ({ user: f.ownerUser, session: f.ownerSession, token: f.ownerToken });
    async function catalog(f, module) {
      if (module === 'service') return { table: 'service', id: f.service.id, route: 'services/' + f.service.id };
      if (module === 'category') return { table: 'serviceCategory', id: f.service.categoryId, route: 'services/categories/business/' + f.business.id + '/' + f.service.categoryId };
      if (module === 'staff') return { table: 'staffProfile', id: f.staff[0].id, route: 'staff/' + f.staff[0].id };
      if (module === 'variant') {
        const row = await db.serviceVariant.create({ data: { serviceId: f.service.id, code: randomUUID(), name: 'TEST ONLY original variant', price: 150, durationMinutes: 45 } });
        return { table: 'serviceVariant', id: row.id, route: 'services/' + f.service.id + '/variants/' + row.id };
      }
      const row = await db.combo.create({ data: { branchId: f.branch.id, name: 'TEST ONLY original combo', price: 100 } });
      await db.comboService.create({ data: { comboId: row.id, serviceId: f.service.id, quantity: 1, sortOrder: 0 } });
      return { table: 'combo', id: row.id, route: 'combos/' + row.id };
    }

    // Includes the original audit oracles: revoked service, disabled category,
    // revoked admin rejection. Additional modules are demonstrated separately.
    for (const module of ['service', 'category', 'variant', 'staff', 'combo']) {
      for (const kind of ['revoke', 'disable', 'grant', 'expire', 'grant-expire']) {
        await t.test(module + ': rejects ' + kind + ' committed during resource wait', async () => {
          const f = await bookingFixture(db, 1), target = await catalog(f, module), account = ownerAccount(f);
          const before = await db[target.table].findUniqueOrThrow({ where: { id: target.id } }), effects = await counts(f.business.id);
          await prepareExpiry(account, kind, f.business.id);
          const response = await blocked('businesses', f.business.id,
            () => call('PATCH', target.route, { name: 'TEST ONLY forbidden mutation' }, account.token),
            () => authorityChange(account, kind, f.business.id));
          assert.equal(response.status, kind === 'grant' || kind === 'grant-expire' ? 404 : 401, await response.text());
          assert.deepEqual(await db[target.table].findUniqueOrThrow({ where: { id: target.id } }), before);
          assert.deepEqual(await counts(f.business.id), effects);
          if (kind === 'revoke') assert.equal((await call('PATCH', target.route, { name: 'TEST ONLY fresh revoked request' }, account.token)).status, 401);
        });
      }
    }
    async function application(kind) {
      const f = await bookingFixture(db, 1), admin = await f.account('PLATFORM_ADMIN');
      const target = kind === 'BUSINESS'
        ? await db.business.create({ data: { ownerId: f.business.ownerId, name: 'TEST ONLY legal application', slug: randomUUID(), status: 'PENDING' } })
        : await db.branch.create({ data: { businessId: f.business.id, name: 'TEST ONLY legal branch', address: 'SYNTHETIC', contactPhone: '0000000000', registrationType: 'BUSINESS_LOCATION', districtId: f.branch.districtId, status: 'PENDING' } });
      const doc = await legalEvidence(db, kind === 'BUSINESS' ? 'Business' : 'Branch', target, f.ownerUser.id);
      if (kind === 'BRANCH') await db.branchDocument.update({ where: { id: doc.id }, data: { documentType: 'BRANCH_REGISTRATION' } });
      return { f, admin, target, doc, businessId: kind === 'BUSINESS' ? target.id : f.business.id,
        table: kind === 'BUSINESS' ? 'business' : 'branch', docTable: kind === 'BUSINESS' ? 'businessDocument' : 'branchDocument',
        route: 'admin/approvals/' + (kind === 'BUSINESS' ? 'businesses/' : 'branches/') + target.id + '/review' };
    }
    const decisionBody = (a, decision) => ({ decision, expectedUpdatedAt: a.target.updatedAt.toISOString(), ...(decision === 'REJECT' ? { note: 'TEST ONLY reason' } : {}) });
    for (const targetKind of ['BUSINESS', 'BRANCH']) for (const decision of ['APPROVE', 'REJECT']) {
      for (const kind of ['revoke', 'disable', 'grant', 'expire', 'grant-expire']) {
        await t.test(targetKind + ' ' + decision + ': rejects ' + kind + ' during wait without audit/outbox/document effects', async () => {
          const a = await application(targetKind), effects = await counts(a.businessId);
          await prepareExpiry(a.admin, kind, null);
          const response = await blocked('businesses', a.businessId,
            () => call('POST', a.route, decisionBody(a, decision), a.admin.token),
            () => authorityChange(a.admin, kind, null));
          assert.equal(response.status, kind === 'grant' || kind === 'grant-expire' ? 403 : 401, await response.text());
          assert.deepEqual(await db[a.table].findUniqueOrThrow({ where: { id: a.target.id } }), a.target);
          assert.equal((await db[a.docTable].findUniqueOrThrow({ where: { id: a.doc.id } })).status, 'SUBMITTED');
          assert.deepEqual(await counts(a.businessId), effects);
        });
      }
    }
    for (const module of ['service', 'category', 'variant', 'staff', 'combo']) {
      await t.test(module + ': valid parallel writes commit and foreign tenant stays forbidden', async () => {
        const f = await bookingFixture(db, 1), target = await catalog(f, module), other = await bookingFixture(db, 1);
        const replies = await Promise.all([1, 2].map(n => call('PATCH', target.route, { name: 'TEST ONLY allowed ' + n }, f.ownerToken)));
        for (const r of replies) assert.equal(r.status, 200, await r.text());
        assert.equal((await counts(f.business.id)).audit, 2);
        assert.equal((await call('PATCH', target.route, { name: 'TEST ONLY foreign' }, other.ownerToken)).status, 403);
        assert.equal((await counts(f.business.id)).audit, 2);
      });
    }
    for (const kind of ['BUSINESS', 'BRANCH']) for (const decision of ['APPROVE', 'REJECT']) {
      await t.test(kind + ' ' + decision + ': parallel decisions commit exactly one audit/outbox and reject stale version', async () => {
        const a = await application(kind);
        const replies = await Promise.all([1, 2].map(() => call('POST', a.route, decisionBody(a, decision), a.admin.token)));
        assert.deepEqual(replies.map(r => r.status).sort(), [200, 409]);
        assert.equal((await db[a.table].findUniqueOrThrow({ where: { id: a.target.id } })).status, decision === 'APPROVE' ? 'APPROVED' : 'REJECTED');
        assert.equal((await db[a.docTable].findUniqueOrThrow({ where: { id: a.doc.id } })).status, decision === 'APPROVE' ? 'APPROVED' : 'REJECTED');
        assert.equal(await db.auditLog.count({ where: { entityId: a.target.id } }), 1);
        assert.equal(await db.notificationOutbox.count({ where: { aggregateId: a.target.id } }), 1);
      });
    }
    for (const module of ['service', 'category', 'variant', 'staff', 'combo']) {
      for (const expiry of ['expire', 'grant-expire']) await t.test(module + ': expiry during a later child lock rolls back mutation and audit', async () => {
        const f = await bookingFixture(db, 1), target = await catalog(f, module), account = ownerAccount(f);
        const before = await db[target.table].findUniqueOrThrow({ where: { id: target.id } });
        await prepareExpiry(account, expiry, f.business.id);
        const table = { service: 'services', category: 'service_categories', variant: 'service_variants', staff: 'staff_profiles', combo: 'combos' }[module];
        const response = await blocked(table, target.id,
          () => call('PATCH', target.route, { name: 'TEST ONLY must roll back' }, f.ownerToken), () => delay(1600));
        assert.equal(response.status, expiry === 'expire' ? 401 : 404, await response.text());
        assert.deepEqual(await db[target.table].findUniqueOrThrow({ where: { id: target.id } }), before);
        assert.deepEqual(await counts(f.business.id), { audit: 0, outbox: 0 });
      });
    }
    for (const kind of ['BUSINESS', 'BRANCH']) for (const decision of ['APPROVE', 'REJECT']) {
      await t.test(kind + ' ' + decision + ': expiry during evidence lock rolls back decision, evidence, audit and outbox', async () => {
        const a = await application(kind);
        await prepareExpiry(a.admin, 'expire', null);
        const response = await blocked(kind === 'BUSINESS' ? 'business_documents' : 'branch_documents', a.doc.id,
          () => call('POST', a.route, decisionBody(a, decision), a.admin.token), () => delay(1600));
        assert.equal(response.status, 401, await response.text());
        assert.deepEqual(await db[a.table].findUniqueOrThrow({ where: { id: a.target.id } }), a.target);
        assert.equal((await db[a.docTable].findUniqueOrThrow({ where: { id: a.doc.id } })).status, 'SUBMITTED');
        assert.deepEqual(await counts(a.businessId), { audit: 0, outbox: 0 });
      });
    }
    for (const resource of ['users', 'user_sessions', 'user_roles']) await t.test('NOWAIT ' + resource + ': bounded conflict releases tenant locks and a fresh valid mutation succeeds', async () => {
      const f = await bookingFixture(db, 1), target = await catalog(f, 'service');
      const grant = await db.userRole.findFirstOrThrow({ where: { userId: f.ownerUser.id, businessId: f.business.id } });
      const id = resource === 'users' ? f.ownerUser.id : resource === 'user_sessions' ? f.ownerSession.id : grant.id;
      await barrier.query('BEGIN');
      try {
        // UPDATE conflicts with every authority fence, unlike NO KEY UPDATE vs SHARE.
        await barrier.query(`SELECT id FROM ${resource} WHERE id=$1::uuid FOR UPDATE`, [id]);
        const response = await call('PATCH', target.route, { name: 'TEST ONLY contention must roll back' }, f.ownerToken);
        assert.equal(response.status, 409, await response.text());
        assert.deepEqual(await counts(f.business.id), { audit: 0, outbox: 0 });
        await observer.query('BEGIN');
        try { await observer.query('SELECT id FROM businesses WHERE id=$1::uuid FOR NO KEY UPDATE NOWAIT', [f.business.id]); }
        finally { await observer.query('ROLLBACK'); }
      } finally { await barrier.query('ROLLBACK'); }
      const response = await call('PATCH', target.route, { name: 'TEST ONLY retry succeeds' }, f.ownerToken);
      assert.equal(response.status, 200, await response.text());
      assert.deepEqual(await counts(f.business.id), { audit: 1, outbox: 0 });
    });
    await t.test('Mutation fence acquired first: revocation waits for commit, then subsequent HTTP requests are rejected', async () => {
      const f = await bookingFixture(db, 1), revoker = new Client({ connectionString: url.href, query_timeout: 10000 });
      await revoker.connect(); await barrier.query('BEGIN');
      let pending, revoked;
      try {
        await barrier.query('SELECT id FROM services WHERE id=$1::uuid FOR UPDATE', [f.service.id]);
        pending = call('PATCH', 'services/' + f.service.id, { name: 'TEST ONLY authorized first' }, f.ownerToken);
        await waitForBlock(); // Writer owns authority fences and waits on this child resource.
        const revokerPid = (await revoker.query('SELECT pg_backend_pid() pid')).rows[0].pid;
        revoked = revoker.query('UPDATE user_sessions SET revoked_at=clock_timestamp() WHERE id=$1::uuid', [f.ownerSession.id]);
        let seen = false;
        for (let n = 0; n < 150; n++) {
          if ((await observer.query('SELECT 1 FROM pg_stat_activity WHERE pid=$1 AND cardinality(pg_blocking_pids(pid))>0', [revokerPid])).rowCount) { seen = true; break; }
          await delay(10);
        }
        assert.ok(seen, 'Revocation must wait on the session SHARE fence');
        await barrier.query('COMMIT');
        const response = await pending; assert.equal(response.status, 200, await response.text());
        await revoked;
        assert.equal((await call('PATCH', 'services/' + f.service.id, { name: 'TEST ONLY forbidden after revoke' }, f.ownerToken)).status, 401);
        assert.equal((await db.service.findUniqueOrThrow({ where: { id: f.service.id } })).name, 'TEST ONLY authorized first');
        assert.equal((await counts(f.business.id)).audit, 1);
      } finally {
        await barrier.query('ROLLBACK');
        if (pending) await pending.catch(() => {}); if (revoked) await revoked.catch(() => {});
        await revoker.end();
      }
    });
    for (const kind of ['BUSINESS', 'BRANCH']) await t.test(kind + ': real SQL failure at outbox insert rolls back prior decision/document/audit writes', async () => {
      const a = await application(kind), original = Client.prototype.query;
      let injected = false;
      Client.prototype.query = function (config, ...args) {
        const sql = typeof config === 'string' ? config : config?.text;
        const values = typeof config === 'string' ? args[0] : config?.values;
        if (/INSERT INTO "public"\."notification_outboxs"/i.test(sql ?? '') && values?.includes(a.target.id)) {
          injected = true;
          return original.call(this, 'SELECT 1/0'); // Real PG 22012 aborts this transaction.
        }
        return original.call(this, config, ...args);
      };
      try { assert.equal((await call('POST', a.route, decisionBody(a, 'APPROVE'), a.admin.token)).status, 500); }
      finally { Client.prototype.query = original; }
      assert.ok(injected, 'Failure must occur after the audit insert, at the actual outbox query');
      assert.deepEqual(await db[a.table].findUniqueOrThrow({ where: { id: a.target.id } }), a.target);
      assert.equal((await db[a.docTable].findUniqueOrThrow({ where: { id: a.doc.id } })).status, 'SUBMITTED');
      assert.deepEqual(await counts(a.businessId), { audit: 0, outbox: 0 });
    });
    for (const module of ['hours', 'time-off', 'qualification']) await t.test('Related staff writer ' + module + ': revoked session cannot commit during business wait', async () => {
      const f = await bookingFixture(db, 1);
      const route = 'staff/' + f.staff[0].id + (module === 'hours' ? '/working-hours' : module === 'time-off' ? '/time-off' : '/services/' + f.service.id);
      const method = module === 'time-off' ? 'POST' : module === 'qualification' ? 'DELETE' : 'PUT';
      const body = module === 'hours' ? { days: Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, isOff: true, intervals: [] })) }
        : module === 'time-off' ? { startsAt: '2050-03-01T03:00:00Z', endsAt: '2050-03-01T04:00:00Z', reason: 'TEST ONLY' } : undefined;
      const response = await blocked('businesses', f.business.id, () => call(method, route, body, f.ownerToken),
        () => authorityChange(ownerAccount(f), 'revoke', f.business.id));
      assert.equal(response.status, 401, await response.text());
      assert.deepEqual(await counts(f.business.id), { audit: 0, outbox: 0 });
      assert.equal(await db.staffTimeOff.count({ where: { staffId: f.staff[0].id } }), 0);
      assert.equal(await db.staffWorkingHour.count({ where: { staffId: f.staff[0].id, isOff: false } }), 7);
      assert.equal((await db.staffService.findUniqueOrThrow({ where: { staffId_serviceId: { staffId: f.staff[0].id, serviceId: f.service.id } } })).active, true);
    });
    await t.test('Valid catalog CRUD retains decimal, conflict, tenant, soft-delete and response contracts', async () => {
      const f = await bookingFixture(db, 1);
      const json = async (method, route, body, status = 200) => {
        const r = await call(method, route, body, f.ownerToken), value = await r.json();
        assert.equal(r.status, status, JSON.stringify(value)); return value;
      };
      const categories = 'services/categories/business/' + f.business.id;
      const category = await json('POST', categories, { name: 'TEST ONLY exact category', slug: randomUUID() }, 201);
      await json('POST', categories, { name: 'TEST ONLY duplicate', slug: category.slug }, 409);
      const service = await json('POST', 'services/branch/' + f.branch.id, { name: 'TEST ONLY exact service', categoryId: category.id, price: '150000.25', durationMinutes: 45 }, 201);
      assert.equal(service.price, '150000.25'); assert.equal(service.branchId, f.branch.id); assert.equal(service.categoryId, category.id);
      await json('DELETE', categories + '/' + category.id, undefined, 409);
      const variantRoute = 'services/' + service.id + '/variants';
      const variant = await json('POST', variantRoute, { code: 'TEST_ONLY', name: 'TEST ONLY variant', price: '175000.50', durationMinutes: 60 }, 201);
      assert.equal(variant.price, '175000.5');
      const combo = await json('POST', 'combos/branch/' + f.branch.id, { name: 'TEST ONLY premium combo', price: '200000', members: [{ serviceId: service.id, variantId: variant.id, quantity: 1, sortOrder: 0 }] }, 201);
      assert.equal(combo.price, '200000'); assert.equal(combo.members.length, 1);
      const staff = await json('POST', 'staff/branch/' + f.branch.id, { name: 'TEST ONLY new staff' }, 201);
      assert.equal(staff.name, 'TEST ONLY new staff');
      for (const route of ['combos/' + combo.id, variantRoute + '/' + variant.id, 'services/' + service.id, 'staff/' + staff.id, categories + '/' + category.id]) await json('DELETE', route);
      assert.ok((await db.service.findUniqueOrThrow({ where: { id: service.id } })).deletedAt);
      assert.ok((await db.combo.findUniqueOrThrow({ where: { id: combo.id } })).deletedAt);
      assert.ok((await db.staffProfile.findUniqueOrThrow({ where: { id: staff.id } })).deletedAt);
      assert.ok((await db.serviceVariant.findUniqueOrThrow({ where: { id: variant.id } })).deletedAt);
      assert.ok((await db.serviceCategory.findUniqueOrThrow({ where: { id: category.id } })).deletedAt);
    });
    await t.test('Valid staff hours, time off and qualification still commit with existing booking warning contracts', async () => {
      const f = await bookingFixture(db, 1), baseRoute = 'staff/' + f.staff[0].id;
      const hours = await call('PUT', baseRoute + '/working-hours', { days: Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, isOff: false, intervals: [{ startTime: '09:00', endTime: '17:00' }] })) }, f.ownerToken);
      assert.equal(hours.status, 200, await hours.clone().text()); assert.equal((await hours.json()).existingBookingsPreserved, true);
      const off = await call('POST', baseRoute + '/time-off', { startsAt: '2050-03-01T03:00:00Z', endsAt: '2050-03-01T04:00:00Z', reason: 'TEST ONLY' }, f.ownerToken);
      assert.equal(off.status, 201, await off.clone().text()); const item = await off.json(); assert.equal(item.existingBookingsPreserved, true);
      assert.equal((await call('DELETE', baseRoute + '/time-off/' + item.id, undefined, f.ownerToken)).status, 200);
      assert.equal((await call('DELETE', baseRoute + '/services/' + f.service.id, undefined, f.ownerToken)).status, 200);
      assert.equal((await call('PUT', baseRoute + '/services/' + f.service.id, {}, f.ownerToken)).status, 200);
      assert.equal((await db.staffService.findUniqueOrThrow({ where: { staffId_serviceId: { staffId: f.staff[0].id, serviceId: f.service.id } } })).active, true);
    });
    await t.test('Catalog still invalidates stale Serializable booking snapshots with the business MVCC fence', async () => {
      const f = await bookingFixture(db, 1);
      await barrier.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
      try {
        const old = (await barrier.query('SELECT price::text FROM services WHERE id=$1', [f.service.id])).rows[0].price;
        const r = await call('PATCH', 'services/' + f.service.id, { price: '120.01' }, f.ownerToken); assert.equal(r.status, 200);
        assert.equal((await barrier.query('SELECT price::text FROM services WHERE id=$1', [f.service.id])).rows[0].price, old);
        await assert.rejects(barrier.query('UPDATE businesses SET updated_at=updated_at WHERE id=$1', [f.business.id]), error => error.code === '40001');
      } finally { await barrier.query('ROLLBACK'); }
    });
    await t.test('Approval still requires rejection reason, valid version, non-self reviewer and private evidence', async () => {
      const a = await application('BUSINESS');
      assert.equal((await call('POST', a.route, { decision: 'REJECT', expectedUpdatedAt: a.target.updatedAt.toISOString(), note: ' ' }, a.admin.token)).status, 400);
      assert.equal((await call('POST', a.route, { decision: 'APPROVE', expectedUpdatedAt: '2000-01-01T00:00:00Z' }, a.admin.token)).status, 409);
      const role = await db.role.findUniqueOrThrow({ where: { code: 'PLATFORM_ADMIN' } });
      await db.userRole.create({ data: { roleId: role.id, userId: a.f.ownerUser.id } });
      assert.equal((await call('POST', a.route, decisionBody(a, 'APPROVE'), a.f.ownerToken)).status, 403);
      await db.mediaFile.update({ where: { id: a.doc.mediaId }, data: { deletedAt: new Date() } });
      assert.equal((await call('POST', a.route, decisionBody(a, 'APPROVE'), a.admin.token)).status, 409);
      assert.deepEqual(await db.business.findUniqueOrThrow({ where: { id: a.target.id } }), a.target);
      assert.deepEqual(await counts(a.businessId), { audit: 0, outbox: 0 });
    });
  } finally {
    if (app) await app.close();
    await barrier.end(); await observer.end();
    S3Client.prototype.send = originalSend;
  }
});
