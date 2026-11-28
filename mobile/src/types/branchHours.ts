export type PublicWorkingDay = Readonly<{
  dayOfWeek: number;
  isOff: boolean;
  openTime: string | null;
  closeTime: string | null;
}>;

// Incomplete configuration is not evidence that a branch is closed.
// Weekly hours alone do not establish current availability or dated exceptions.
export type PublicBranchHours = Readonly<{
  configured: boolean;
  days: readonly PublicWorkingDay[];
}>;
