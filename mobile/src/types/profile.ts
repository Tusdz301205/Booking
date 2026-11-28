export type OwnProfile = Readonly<{
  id: string; customerId: string; email: string; fullName: string;
  phone: string | null; address: string | null; dateOfBirth: string | null; avatarMediaId: string | null;
  isEmailVerified: boolean; isPhoneVerified: boolean; updatedAt: string;
}>;
export type ProfilePatch = Readonly<{
  fullName?: string; phone?: string | null; address?: string | null;
  dateOfBirth?: string | null; avatarMediaId?: string | null;
}>;
