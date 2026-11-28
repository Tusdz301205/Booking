import type { NavigatorScreenParams } from '@react-navigation/native';

// Pure contracts/layout used while real destination screens are migrated in
// sequence. No navigator or placeholder screen is imported here.
export const TAB_BAR_CLEARANCE = 24;
export type CustomerBookingIntent = Readonly<
  { branchId: string; serviceIds: readonly string[]; initialStaffId?: string; comboId?: never }
  | { branchId: string; comboId: string; serviceIds?: never; initialStaffId?: never }
>;
export type BookingServiceChoice = Readonly<{ serviceId: string; quantity: number }>;
export type BrowseStackParamList = {
  HomeMain: undefined;
  ComboDetail: { comboId: string };
  VenueDetail: { venueId: string; serviceId?: string; serviceIds?: string[]; rebooking?: boolean };
  ServiceDetail: { serviceId: string; initialStaffId?: string };
  StaffDetail: { staffId: string };
  // Navigation intent only. The real Booking screen re-reads catalog and slots.
  Booking: CustomerBookingIntent;
  AddService: Readonly<{ branchId: string; selected: readonly BookingServiceChoice[]; onConfirm: (selected: readonly BookingServiceChoice[]) => boolean }>;
};
export type SearchTabParamList = {
  DiaDiem: NavigatorScreenParams<BrowseStackParamList> | undefined;
  TimKiem: { initialQuery?: string; categoryId?: string } | undefined;
  LichHen: NavigatorScreenParams<HoatDongStackParamList> | undefined;
  TinNhan: NavigatorScreenParams<ChatStackParamList> | undefined;
};
export type ChatParams = { conversationId?: string; bookingId?: string; intentId?: string };
export type ChatStackParamList = { ChatInbox: ChatParams | undefined };
export type HoatDongStackParamList = {
  Waitlist: {entryId?:string} | undefined;
  ChatInbox: ChatParams | undefined;
  HoatDongMain: undefined;
  AppointmentDetail: { id: string };
  CalendarView: undefined;
  RecurringPlans: undefined;
  RecurringPlanDetail: { id: string };
  Reschedule: { bookingId: string };
  ChangeRequests: { bookingId?: string } | undefined;
  ChangeRequestDetail: { id: string; expectedBookingId?: string };
};
export type AccountStackParamList = {
  ChatInbox: ChatParams | undefined;
  AccountMain: undefined;
  Wallet: undefined;
  Messages: undefined;
  Favorites: undefined;
  Profile: undefined;
  Settings: undefined;
  AccountDeletion: undefined;
  Support: undefined;
  ChangePassword: undefined;
  AddressForm: { addressType: 'home' };
};
