import AccountDeletionScreen from '../screens/AccountDeletionScreen';
import WalletScreen from '../components/Wallet';
import React from 'react';
import ChatInboxScreen from '../screens/ChatInboxScreen';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { AccountStackParamList } from './customerTypes';
import AccountScreen from '../screens/AccountScreen';
import FavoritesScreen from '../screens/FavoritesScreen';
import MessagesScreen from '../screens/MessagesScreen';
import ProfileScreen from '../screens/ProfileScreen';
import SettingsScreen from '../screens/SettingsScreen';
import SupportScreen from '../screens/SupportScreen';
import AddressFormScreen from '../screens/AddressFormScreen';
import ChangePasswordScreen from '../screens/ChangePasswordScreen';

export type { AccountStackParamList } from './customerTypes';
const Stack = createNativeStackNavigator<AccountStackParamList>();
export default function AccountStack() {
  return <Stack.Navigator initialRouteName="AccountMain" screenOptions={{ headerShown: false }}>
    <Stack.Screen name="ChatInbox" component={ChatInboxScreen} />
    <Stack.Screen name="Wallet" component={WalletScreen} />
    <Stack.Screen name="AccountMain" component={AccountScreen} />
    <Stack.Screen name="Favorites" component={FavoritesScreen} />
    <Stack.Screen name="Messages" component={MessagesScreen} />
    <Stack.Screen name="Profile" component={ProfileScreen} />
    <Stack.Screen name="AccountDeletion" component={AccountDeletionScreen}/><Stack.Screen name="Settings" component={SettingsScreen} />
    <Stack.Screen name="Support" component={SupportScreen} />
    <Stack.Screen name="AddressForm" component={AddressFormScreen} />
    <Stack.Screen name="ChangePassword" component={ChangePasswordScreen} />
  </Stack.Navigator>;
}
