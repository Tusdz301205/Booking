import { type AddressFields, addressFields } from '../locations/addresskit.js';
import { InternalServerErrorException } from '@nestjs/common';
import type { BranchRegistrationType } from '../generated/prisma/client.js';

type LocationSource = AddressFields & { address: string; wardId?: string | null; districtId?: string | null; registrationType?: BranchRegistrationType | null };

// Server-owned whitelist, shared by revision comparison and booking snapshots.
// No public input, arbitrary payload property or live object reference escapes.
export function snapshotBranchLocation(branch: LocationSource) {
  return { ...Object.fromEntries(addressFields.filter(k=>branch[k]!=null).map(k=>[k,branch[k]])) as AddressFields, address: branch.address, wardId: branch.wardId ?? null, districtId: branch.districtId ?? null, registrationType: branch.registrationType ?? null };
}
export function snapshotBookingLocation(branch: LocationSource) {
  return { address: branch.address, wardId: branch.wardId ?? null, districtId: branch.districtId ?? null };
}
export function bookingLocationAddress(snapshot: unknown, currentAddress: string) {
  // Legacy rows remain readable, but revision activation must reject them until
  // their original location has been preserved by an explicitly approved step.
  if (snapshot === null || snapshot === undefined) return currentAddress;
  if (typeof snapshot !== 'object' || Array.isArray(snapshot) || !('address' in snapshot)
    || typeof snapshot.address !== 'string' || !snapshot.address.trim()) throw new InternalServerErrorException('Booking location snapshot is unavailable');
  return snapshot.address;
}
