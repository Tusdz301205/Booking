export type BookingDatabaseFailure = 'RETRY_TRANSACTION' | 'CAPACITY_CONFLICT' | 'COMMAND_EXISTS' | 'UNKNOWN';
type CommandModel = 'Booking' | 'AppointmentChangeRequest' | 'RecurringBookingPlan';
function commandFields(value: unknown, model: CommandModel): boolean {
  if (!Array.isArray(value) || value.length !== 2) return false;
  const fields = new Set(value);
  return model !== 'AppointmentChangeRequest'
    ? fields.has('command_actor_id') && fields.has('key_hash') || fields.has('commandActorId') && fields.has('keyHash')
    : fields.has('requested_by_id') && fields.has('key_hash') || fields.has('requestedById') && fields.has('keyHash');
}
// Inspect only structured adapter metadata. Never parse/return raw SQL, detail,
// messages or credentials; callers catch the entire awaited transaction/COMMIT.
export function classifyBookingDatabaseFailure(error: unknown, model: CommandModel = 'Booking'): BookingDatabaseFailure {
  const table = model === 'Booking' ? 'bookings' : model === 'RecurringBookingPlan' ? 'recurring_booking_plans' : 'appointment_change_requests';
  const commandIndex = table + (model === 'AppointmentChangeRequest' ? '_requested_by_id_key_hash_key' : '_command_actor_id_key_hash_key');
  const queue: unknown[] = [error], seen = new Set<object>();
  let retry = false, exclusion = false, unique = false, exactIndex = false, fields = false, booking = false, otherModel = false;
  for (let count = 0; queue.length && count < 32; count++) {
    const value = queue.shift();
    if (!value || typeof value !== 'object' || seen.has(value)) continue;
    seen.add(value);
    const node = value as Record<string, unknown>;
    for (const code of [node.code, node.originalCode]) {
      if (code === 'P2034' || code === '40001' || code === '40P01') retry = true;
      if (code === '23P01') exclusion = true;
      if (code === 'P2002' || code === '23505') unique = true;
    }
    if (node.modelName === model || node.table === table) booking = true;
    if (typeof node.modelName === 'string' && node.modelName !== model) otherModel = true;
    if (node.target === commandIndex || node.index === commandIndex || node.constraint === commandIndex) exactIndex = true;
    if (commandFields(node.target, model) || commandFields(node.fields, model)) fields = true;
    for (const key of ['meta', 'cause', 'driverAdapterError', 'constraint']) {
      if (node[key] && typeof node[key] === 'object') queue.push(node[key]);
    }
  }
  if (retry) return 'RETRY_TRANSACTION';
  if (exclusion) return 'CAPACITY_CONFLICT';
  if (unique && !otherModel && (exactIndex || booking && fields)) return 'COMMAND_EXISTS';
  return 'UNKNOWN';
}
