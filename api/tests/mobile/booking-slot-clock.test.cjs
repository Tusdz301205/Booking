const test = require('node:test'), assert = require('node:assert/strict');
const { load } = require('./source-harness.cjs'), { setup } = require('./booking-availability-fixture.cjs');
const clockApi = load('src/utils/bookingSlotClock.ts');
function fixture() { const f = setup(), receipt = f.page(); receipt.serverNow = new Date(Date.parse(receipt.slots[0].start) - 2000).toISOString(); return { receipt, serverNow: Date.parse(receipt.serverNow) }; }

test('slot clock includes whole request elapsed, exact object membership and strict start boundary without mutating the receipt', () => {
  const { receipt, serverNow } = fixture(); let now = 500; const clock = clockApi.createBookingSlotClock(receipt, 0, () => now), first = receipt.slots[0]; let snapshot = clock.snapshot(); assert.equal(snapshot.estimatedServerTime, serverNow + 500); assert.equal(snapshot.slots.length, 2); assert.equal(snapshot.nextDelayMs, 1500); assert.equal(clock.canSelect(first), true); assert.equal(clock.canSelect({ ...first }), false); assert.equal(clock.canSelect(undefined), false); now = 1999; assert.equal(clock.canSelect(first), true); now = 2000; assert.equal(clock.canSelect(first), false); snapshot = clock.snapshot(); assert.equal(snapshot.expiredSlotCount, 1); assert.equal(snapshot.slots[0], receipt.slots[1]); assert.equal(receipt.slots.length, 2); assert.ok(Object.isFrozen(snapshot)); assert.ok(Object.isFrozen(snapshot.slots));
});

test('a delayed body can already have expired slots at its first observation', () => {
  const { receipt } = fixture(), clock = clockApi.createBookingSlotClock(receipt, 100, () => 3100); assert.equal(clock.snapshot().expiredSlotCount, 1); assert.equal(clock.canSelect(receipt.slots[0]), false); assert.equal(clock.canSelect(receipt.slots[1]), true);
});

test('genuine empty, all elapsed and unknown clock have distinct projections', () => {
  const { receipt } = fixture(), empty = clockApi.createBookingSlotClock({ ...receipt, slots: [] }, 0, () => 100), elapsed = clockApi.createBookingSlotClock(receipt, 0, () => 3602000), unknown = clockApi.createBookingSlotClock(receipt, null, () => 100);
  assert.equal(empty.snapshot().slotTime, 'KNOWN'); assert.equal(empty.snapshot().slots.length, 0); assert.equal(empty.snapshot().expiredSlotCount, 0); assert.equal(elapsed.snapshot().slots.length, 0); assert.equal(elapsed.snapshot().expiredSlotCount, 2); assert.equal(elapsed.snapshot().nextDelayMs, null); assert.equal(unknown.snapshot().slotTime, 'UNKNOWN'); assert.equal(unknown.snapshot().slots, undefined); assert.equal(unknown.snapshot().expiredSlotCount, null);
});

test('clock rollback above request start cannot revive an expired slot, even after a later forward observation', () => {
  const { receipt } = fixture(); let now = 3000; const clock = clockApi.createBookingSlotClock(receipt, 0, () => now); assert.equal(clock.canSelect(receipt.slots[0]), false); now = 500; assert.equal(clock.canSelect(receipt.slots[0]), false); assert.equal(clock.snapshot().slotTime, 'UNKNOWN'); now = 4000; assert.equal(clock.canSelect(receipt.slots[1]), false); assert.equal(clock.snapshot().slots, undefined);
  const fresh = { ...receipt, serverNow: new Date(Date.parse(receipt.serverNow) + 4000).toISOString(), slots: [receipt.slots[1]] }, newClock = clockApi.createBookingSlotClock(fresh, now, () => now); assert.equal(newClock.canSelect(fresh.slots[0]), true); assert.equal(clock.canSelect(receipt.slots[0]), false);
});

test('nonfinite/negative/unsafe/missing/thrown clock observations fail closed and stay unknown', () => {
  const { receipt } = fixture();
  for (const bad of [NaN, Infinity, -1, Number.MAX_SAFE_INTEGER + 1, null, undefined]) { let now = bad; const clock = clockApi.createBookingSlotClock(receipt, 0, () => now); assert.equal(clock.snapshot().slotTime, 'UNKNOWN'); now = 0; assert.equal(clock.snapshot().slotTime, 'UNKNOWN'); assert.equal(clock.canSelect(receipt.slots[0]), false); }
  const thrown = clockApi.createBookingSlotClock(receipt, 0, () => { throw Error('TEST ONLY clock'); }); assert.equal(thrown.canSelect(receipt.slots[0]), false); assert.equal(clockApi.readBookingMonotonic(), null);
});

test('elapsed subtraction remains exact near safe monotonic origins instead of losing milliseconds to timestamp addition', () => {
  const { receipt, serverNow } = fixture();
  for (let offset = 0; offset < 8; offset++) { const now = Number.MAX_SAFE_INTEGER - offset, requestedAt = now - 1, clock = clockApi.createBookingSlotClock(receipt, requestedAt, () => now); assert.equal(clock.snapshot().estimatedServerTime, serverNow + 1, 'origin offset ' + offset); }
});

test('unrepresentable estimated server time is sticky unknown; fractional elapsed remains conservative', () => {
  const { receipt, serverNow } = fixture(); let now = Number.MAX_SAFE_INTEGER; const invalid = clockApi.createBookingSlotClock(receipt, 0, () => now); assert.equal(invalid.snapshot().slotTime, 'UNKNOWN'); now = 0; assert.equal(invalid.snapshot().slotTime, 'UNKNOWN'); const fractional = clockApi.createBookingSlotClock(receipt, 10.5, () => 11.25); assert.equal(fractional.snapshot().estimatedServerTime, serverNow + 0.75); assert.equal(fractional.snapshot().nextDelayMs, 2000);
});
