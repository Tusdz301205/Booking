import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import type { NavigatorScreenParams } from '@react-navigation/native';
import type { AccountStackParamList, SearchTabParamList } from './customerTypes';
import HomeStack from './HomeStack';
import HoatDongStack from './HoatDongStack';
import AccountStack from './AccountStack';
import ChatStack from './ChatStack';
import SearchScreen from '../screens/SearchScreen';
import CustomTabBar from './CustomTabBar';
import CustomerProviders from '../context/CustomerProviders';

export type RootTabParamList = SearchTabParamList & {
  TaiKhoan: NavigatorScreenParams<AccountStackParamList> | undefined;
};
const Tab = createBottomTabNavigator<RootTabParamList>();
export default function RootTabs() {
  return <CustomerProviders><Tab.Navigator screenOptions={{ headerShown: false }} tabBar={props => <CustomTabBar {...props} />}>
    <Tab.Screen name="DiaDiem" component={HomeStack} />
    <Tab.Screen name="TimKiem" component={SearchScreen} />
    <Tab.Screen name="LichHen" component={HoatDongStack} />
    <Tab.Screen name="TinNhan" component={ChatStack} />
    <Tab.Screen name="TaiKhoan" component={AccountStack} />
  </Tab.Navigator></CustomerProviders>;
}
