import React from 'react';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import BrandTabBar, { type TabConfig } from '../ui/BrandTabBar';
export { TAB_BAR_CLEARANCE } from './customerTypes';

const HIDDEN_ROUTES = [
  'ComboDetail', 'VenueDetail', 'ServiceDetail', 'StaffDetail', 'Booking', 'AddService',
  'AppointmentDetail', 'CalendarView', 'Reschedule', 'RecurringPlans', 'RecurringPlanDetail',
  'ChangeRequests', 'ChangeRequestDetail', 'Favorites', 'Messages', 'Profile', 'Settings',
  'Support', 'AddressForm', 'ChangePassword',
];
const TAB_CONFIG: TabConfig = {
  DiaDiem: { label: 'Khám phá', icon: 'compass-outline', activeIcon: 'compass' },
  TimKiem: { label: 'Tìm kiếm', icon: 'search-outline', activeIcon: 'search' },
  LichHen: { label: 'Lịch hẹn', icon: 'calendar-outline', activeIcon: 'calendar' },
  TinNhan: { label: 'Tin nhắn', icon: 'chatbubbles-outline', activeIcon: 'chatbubbles' },
  TaiKhoan: { label: 'Tài khoản', icon: 'person-outline', activeIcon: 'person' },
};
export default function CustomTabBar(props: BottomTabBarProps) {
  return <BrandTabBar {...props} config={TAB_CONFIG} hiddenRoutes={HIDDEN_ROUTES} />;
}
