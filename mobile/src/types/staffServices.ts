// Current public qualification projected to its actual Service and verified Staff ID.
// This is not the full Service detail DTO or proof of a currently available slot.
export type PublicQualifiedService = Readonly<{
  id: string;
  staffId: string;
  branchId: string;
  categoryId: string;
  name: string;
  price: string;
  durationMinutes: number;
}>;
