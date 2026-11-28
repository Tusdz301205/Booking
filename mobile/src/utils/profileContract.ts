import type { OwnProfile, ProfilePatch } from '../types/profile';
import { catalogId, record, requiredText, text } from './catalogContract';
import { ApiError } from './requestError';

function fail(status = 502): never { throw new ApiError(status === 400 ? 'Thông tin hồ sơ chưa hợp lệ.' : 'Dữ liệu hồ sơ chưa hợp lệ. Hãy tải lại.', status); }
const length = (value: string) => Array.from(value).length - (value.match(/[^\uFE0F\uFE0E][\uFE0F\uFE0E]/gu)?.length ?? 0);
function date(value: unknown, status = 502): string | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) fail(status);
  const day = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(+day) || day.toISOString().slice(0, 10) !== value || +day > Date.now()) fail(status);
  return value;
}
function phone(value: unknown, status = 502): string | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^\+?[0-9]{8,15}$/.test(value)) fail(status);
  return value;
}
export function ownProfile(value: unknown, expectedUserId: string): OwnProfile {
  const raw = record(value), id = catalogId(raw.id), customerId = catalogId(raw.customerId), fullName = requiredText(raw.fullName, 120);
  if (id !== catalogId(expectedUserId) || length(fullName) < 2 || fullName !== fullName.trim() || typeof raw.isEmailVerified !== 'boolean' || typeof raw.isPhoneVerified !== 'boolean'
    || typeof raw.updatedAt !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(raw.updatedAt)
    || !Number.isFinite(Date.parse(raw.updatedAt)) || new Date(raw.updatedAt).toISOString() !== raw.updatedAt) fail();
  return Object.freeze({ id, customerId, fullName, email: requiredText(raw.email, 320), phone: phone(raw.phone), address: text(raw.address, 500, true),
    dateOfBirth: date(raw.dateOfBirth), avatarMediaId: raw.avatarMediaId === null ? null : catalogId(raw.avatarMediaId),
    isEmailVerified: raw.isEmailVerified, isPhoneVerified: raw.isPhoneVerified, updatedAt: raw.updatedAt });
}
export function profilePatch(value: unknown): ProfilePatch {
  try {
    const raw = record(value), allowed = ['fullName', 'phone', 'address', 'dateOfBirth', 'avatarMediaId'];
    if (Object.keys(raw).some(key => !allowed.includes(key))) fail(400);
    const patch: { fullName?: string; phone?: string | null; address?: string | null; dateOfBirth?: string | null; avatarMediaId?: string | null } = {};
    if (raw.fullName !== undefined) { if (typeof raw.fullName !== 'string') fail(400); const name = raw.fullName.trim();
      if (length(name) < 2) fail(400); patch.fullName = requiredText(name, 120); }
    if (raw.phone !== undefined) patch.phone = phone(raw.phone, 400);
    if (raw.address !== undefined) patch.address = text(raw.address, 500, true);
    if (raw.dateOfBirth !== undefined) patch.dateOfBirth = date(raw.dateOfBirth, 400);
    if (raw.avatarMediaId !== undefined) patch.avatarMediaId = raw.avatarMediaId === null ? null : catalogId(raw.avatarMediaId, 400);
    if (!Object.keys(patch).length) fail(400);
    return Object.freeze(patch);
  } catch { return fail(400); }
}
export function profileReceipt(value: unknown, expectedUserId: string, patch: ProfilePatch): OwnProfile {
  const profile = ownProfile(value, expectedUserId);
  for (const key of Object.keys(patch) as (keyof ProfilePatch)[]) if (profile[key] !== patch[key]) fail();
  return profile;
}
