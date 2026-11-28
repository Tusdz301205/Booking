const { test } = require('node:test');
const assert = require('node:assert/strict');

test('Mutation retry uses structured NOWAIT metadata only', async () => {
  const { mutationLockUnavailable: retry } = await import('../../dist/common/mutation-authority.js');
  for (const error of [{ code: '55P03' }, { meta: { code: '55P03' } }, { cause: { driverAdapterError: { cause: { originalCode: '55P03' } } } }]) assert.equal(retry(error), true);
  for (const error of [null, '55P03', { code: 'P2002' }, { code: '40P01' }, { code: '40001' }, { message: '55P03' }, { meta: { detail: '55P03' } }]) assert.equal(retry(error), false);
  const cyclic = {}; cyclic.cause = cyclic; assert.equal(retry(cyclic), false);
});

test('Mutation retries the whole transaction, preserves isolation and returns its committed result', async () => {
  const { mutationTransaction } = await import('../../dist/common/mutation-authority.js');
  let calls = 0, callbacks = 0;
  const client = { $transaction: async (work, options) => {
    calls++; assert.deepEqual(options, { isolationLevel: 'ReadCommitted' });
    const value = await work({ attempt: calls });
    if (calls < 3) throw { meta: { code: '55P03' } }; // Includes errors at COMMIT.
    return value;
  } };
  assert.equal(await mutationTransaction(client, async tx => { callbacks++; return tx.attempt; }), 3);
  assert.equal(calls, 3); assert.equal(callbacks, 3);
});

test('Persistent authority contention is bounded and becomes a safe conflict', async () => {
  const { mutationTransaction } = await import('../../dist/common/mutation-authority.js');
  let calls = 0;
  await assert.rejects(mutationTransaction({ $transaction: async () => { calls++; throw { meta: { code: '55P03' } }; } }, async () => {}), error => error.getStatus() === 409);
  assert.equal(calls, 4);
});

test('Mutation does not retry permission, optimistic version, constraint or unrelated failures', async () => {
  const { mutationTransaction } = await import('../../dist/common/mutation-authority.js');
  const { UnauthorizedException, ForbiddenException, NotFoundException, ConflictException } = require('@nestjs/common');
  for (const error of [new UnauthorizedException(), new ForbiddenException(), new NotFoundException(), new ConflictException(), { code: 'P2002' }, { meta: { code: '23514' } }]) {
    let calls = 0;
    await assert.rejects(mutationTransaction({ $transaction: async () => { calls++; throw error; } }, async () => {}), actual => actual === error);
    assert.equal(calls, 1);
  }
});
