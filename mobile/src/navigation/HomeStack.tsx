import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { BrowseStackParamList } from './customerTypes';
import HomeScreen from '../screens/HomeScreen';
import ComboDetailScreen from '../screens/ComboDetailScreen';
import ServiceDetailScreen from '../screens/ServiceDetailScreen';
import StaffDetailScreen from '../screens/StaffDetailScreen';
import VenueDetailScreen from '../screens/VenueDetailScreen';
import BookingScreen from '../screens/BookingScreen';
import AddServiceScreen from '../screens/AddServiceScreen';

export type HomeStackParamList = BrowseStackParamList;
const Stack = createNativeStackNavigator<HomeStackParamList>();
export default function HomeStack() {
  return <Stack.Navigator screenOptions={{ headerShown: false }}>
    <Stack.Screen name="HomeMain" component={HomeScreen} />
    <Stack.Screen name="ComboDetail" component={ComboDetailScreen} />
    <Stack.Screen name="ServiceDetail" component={ServiceDetailScreen} />
    <Stack.Screen name="StaffDetail" component={StaffDetailScreen} />
    <Stack.Screen name="VenueDetail" component={VenueDetailScreen} />
    <Stack.Screen name="Booking" component={BookingScreen} />
    <Stack.Screen name="AddService" component={AddServiceScreen} />
  </Stack.Navigator>;
}
