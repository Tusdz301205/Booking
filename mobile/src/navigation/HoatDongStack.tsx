import WaitlistScreen from '../screens/WaitlistScreen';
import React from 'react';
import ChatInboxScreen from '../screens/ChatInboxScreen';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { HoatDongStackParamList } from './customerTypes';
import LichHenScreen from '../screens/LichHenScreen';
import AppointmentDetailScreen from '../screens/AppointmentDetailScreen';
import AppointmentCalendarScreen from '../screens/AppointmentCalendarScreen';
import RescheduleScreen from '../screens/RescheduleScreen';
import RecurringPlansScreen from '../screens/RecurringPlansScreen';
import RecurringPlanDetailScreen from '../screens/RecurringPlanDetailScreen';
import ChangeRequestsScreen from '../screens/ChangeRequestsScreen';
import ChangeRequestDetailScreen from '../screens/ChangeRequestDetailScreen';

export type { HoatDongStackParamList } from './customerTypes';
const Stack = createNativeStackNavigator<HoatDongStackParamList>();
export default function HoatDongStack() {
  return <Stack.Navigator initialRouteName="HoatDongMain" screenOptions={{ headerShown: false }}>
    <Stack.Screen name="ChatInbox" component={ChatInboxScreen} />
    <Stack.Screen name="Waitlist" component={WaitlistScreen} />
    <Stack.Screen name="HoatDongMain" component={LichHenScreen} />
    <Stack.Screen name="AppointmentDetail" component={AppointmentDetailScreen} />
    <Stack.Screen name="CalendarView" component={AppointmentCalendarScreen} />
    <Stack.Screen name="Reschedule" component={RescheduleScreen} />
    <Stack.Screen name="RecurringPlans" component={RecurringPlansScreen} />
    <Stack.Screen name="RecurringPlanDetail" component={RecurringPlanDetailScreen} />
    <Stack.Screen name="ChangeRequests" component={ChangeRequestsScreen} />
    <Stack.Screen name="ChangeRequestDetail" component={ChangeRequestDetailScreen} />
  </Stack.Navigator>;
}
