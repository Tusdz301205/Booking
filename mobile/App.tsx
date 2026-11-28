import {pushNotifications} from './src/context/pushNotifications';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { DefaultTheme, getStateFromPath, NavigationContainer } from '@react-navigation/native';
import type { LinkingOptions } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { BeVietnamPro_400Regular } from '@expo-google-fonts/be-vietnam-pro/400Regular';
import { BeVietnamPro_500Medium } from '@expo-google-fonts/be-vietnam-pro/500Medium';
import { BeVietnamPro_600SemiBold } from '@expo-google-fonts/be-vietnam-pro/600SemiBold';
import { BeVietnamPro_700Bold } from '@expo-google-fonts/be-vietnam-pro/700Bold';
import RootStack from './src/navigation/RootStack';
import type { RootStackParamList } from './src/navigation/RootStack';
import { createGuestRedirect, navigationRef } from './src/navigation/navigationRef';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { customerAuth } from './src/context/customerAuth';
import { colors, type } from './src/theme';

const NotoSerif_400Regular = require('./assets/fonts/NotoSerif-Regular.ttf');

export const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['beautybook://'],
  config: { screens: { ResetPassword: 'reset-password' } },
  getStateFromPath: (path, options) => {
    const state = getStateFromPath(path, options);
    return state ? { ...state, routes: state.routes.map(route => {
      if (route.name !== 'ResetPassword') return route;
      const token = route.params && 'token' in route.params ? route.params.token : undefined;
      return { ...route, params: typeof token === 'string' && /^[a-f0-9]{64}$/.test(token) ? { token } : {} };
    }) } : undefined;
  },
};
const navigationTheme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, primary: colors.primary, background: colors.background, card: colors.surface, text: colors.heading, border: colors.border, notification: colors.primary } };
const BRAND_TOP_ROUTES = ['Login', 'Register', 'ForgotPassword', 'ResetPassword', 'HomeMain', 'AccountMain', 'VenueDetail', 'ComboDetail', 'HoatDongMain'];

export function AppNavigation() {
  const { isRestoring } = useAuth(), [routeName, setRouteName] = useState<string>();
  useEffect(()=>pushNotifications.start(),[]);
  const startupFinished = useRef(false);
  if (!isRestoring) startupFinished.current = true;
  const lifetime = useRef({ active: false });
  const redirect = useMemo(() => createGuestRedirect(navigationRef, () => AppState.currentState === 'active'), []);
  const updateRoute = () => { if (lifetime.current.active && AppState.currentState === 'active') setRouteName(navigationRef.getCurrentRoute()?.name); };
  useEffect(() => {
    let active = true; lifetime.current.active = true; redirect.start();
    const off = customerAuth.subscribe(redirect.observe);
    const native = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', () => {
      if (active) { redirect.observe(); updateRoute(); }
    });
    return () => { active = false; lifetime.current.active = false; off(); native?.remove(); redirect.stop(); };
  }, [redirect]);
  if (isRestoring && !startupFinished.current) return <><StatusBar style="dark" /><View style={styles.restoring}>
    <ActivityIndicator size="large" color={colors.primary} /><Text style={styles.restoringText}>Đang khôi phục phiên đăng nhập...</Text>
  </View></>;
  return <><StatusBar style={BRAND_TOP_ROUTES.includes(routeName || '') ? 'light' : 'dark'} />
    <NavigationContainer theme={navigationTheme} ref={navigationRef} linking={linking} onReady={() => { if (lifetime.current.active) { updateRoute(); redirect.observe(); pushNotifications.flush(); } }} onStateChange={updateRoute}>
      <RootStack />
    </NavigationContainer>
  </>;
}
export default function App() {
  const [fontsLoaded, fontError] = useFonts({ BeVietnamPro_400Regular, BeVietnamPro_500Medium, BeVietnamPro_600SemiBold, BeVietnamPro_700Bold, NotoSerif_400Regular });
  if (!fontsLoaded && !fontError) return <View style={styles.restoring}><ActivityIndicator size="large" color={colors.primary} /></View>;
  return <SafeAreaProvider><AuthProvider><AppNavigation /></AuthProvider></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  restoring: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    backgroundColor: colors.background,
  },
  restoringText: { ...type.secondary },
});
