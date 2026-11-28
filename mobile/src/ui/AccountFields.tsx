import React, { useEffect, useRef } from 'react';
import { AppState, Pressable, StyleSheet, Text, View, type AccessibilityRole, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, elevation, layout, radius, space, type, fw } from '../theme';
import { captureApiSession, getApiSession, isApiSessionCurrent } from '../api/client';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { AuthStackParamList } from '../navigation/authTypes';
import type { useAuth } from '../context/AuthContext';
import type { useOwnProfile } from '../hooks/useOwnProfile';
import { customerCan } from '../utils/customerSession';
import { detailErrorMessage } from '../components/DetailPageStatus';
import { EmptyState, LoadingState } from './States';
import Notice from './Notice';

type Flow = ReturnType<typeof useOwnProfile>;
type Auth = ReturnType<typeof useAuth>;
export function useAccountRecovery(flow: Flow, auth: Auth, focused: boolean,
  navigation: { goBack: () => void; getParent: <T>() => T | undefined }) {
  const lifetime = useRef({ active: true, focused, epoch: 0 }); lifetime.current.focused = focused; const epoch = lifetime.current.epoch;
  useEffect(() => { lifetime.current.active = true; const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', () => { lifetime.current.epoch++; });
    return () => { lifetime.current.active = false; subscription?.remove(); };
  }, []);
  const login = () => { if (flow.currentView()) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' }); };
  const recover = async () => { if (!flow.currentView()) return;
    try { const pending = auth.logout(), signedOut = captureApiSession(); await pending;
      if (lifetime.current.active && lifetime.current.focused && lifetime.current.epoch === epoch && AppState.currentState === 'active'
        && isApiSessionCurrent(signedOut) && getApiSession() === null) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' });
    } catch { /* AuthContext exposes session/storage recovery. */ }
  };
  return { login, recover, back: () => { if (flow.currentView()) navigation.goBack(); } };
}
export function AccountState({ flow, auth, recovery, label }: { flow: Flow; auth: Auth; recovery: ReturnType<typeof useAccountRecovery>; label: string }) {
  if (auth.phase === 'GUEST') return <EmptyState icon="person-circle-outline" title={`Đăng nhập để xem ${label}`} actionLabel="Đăng nhập" onAction={recovery.login} />;
  if (auth.phase === 'AUTHENTICATED' && !customerCan(getApiSession(), 'account.self')) return <Notice tone="warning" title="Phiên khách hàng cần xác minh lại" message="Quyền xem hồ sơ đã hết hạn." actionLabel="Đăng nhập lại" onAction={recovery.recover} />;
  if (flow.phase === 'SUSPENDED') return <Notice tone={auth.phase === 'RECOVERY' ? 'warning' : 'info'} title={`Chưa thể xem ${label}`} message={auth.error || 'Đang xác minh phiên đăng nhập.'}
    actionLabel={auth.canRetry ? 'Thử lại phiên' : undefined} onAction={() => { if (flow.currentView()) void auth.retryRestore().catch(() => {}); }} />;
  if (flow.error) return <EmptyState icon="cloud-offline-outline" title={`Không tải được ${label}`} message={detailErrorMessage(flow.error)} actionLabel="Thử lại" onAction={flow.reload} />;
  return <LoadingState message={`Đang tải ${label}…`} />;
}

type cardProps = {
  children: React.ReactNode;
  onPress?: () => void;
  tone?: 'surface' | 'muted' | 'brand' | 'plum';
  padded?: boolean;
  raised?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityRole?: AccessibilityRole;
  style?: StyleProp<ViewStyle>;
};

const backgrounds = { surface: colors.surface, muted: colors.surfaceMuted, brand: colors.primarySoft, plum: colors.secondary };

export function Card({ children, onPress, tone = 'surface', padded = true, raised, accessibilityLabel, accessibilityHint, accessibilityRole, style }: cardProps) {
  const base = [cardStyles.card, { backgroundColor: backgrounds[tone] }, tone === 'surface' && cardStyles.border, padded && cardStyles.padded, raised && elevation.card];
  if (!onPress) return <View accessibilityLabel={accessibilityLabel} style={[...base, style]}>{children}</View>;
  return (
    <Pressable
      accessibilityRole={accessibilityRole ?? 'button'}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      style={({ pressed }) => [...base, pressed && { backgroundColor: tone === 'plum' ? '#30291F' : tone === 'surface' ? colors.surfacePressed : colors.secondarySoft }, style]}
    >
      {children}
    </Pressable>
  );
}

const cardStyles = StyleSheet.create({
  card: { borderRadius: radius.lg, overflow: 'hidden' },
  border: { borderWidth: 1, borderColor: colors.border },
  padded: { padding: layout.cardPadding },
});

type rowProps = {
  label: string;
  detail?: string;
  value?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress?: () => void;
  danger?: boolean;
  chevron?: boolean;
  divider?: boolean;
  accessibilityHint?: string;
  right?: React.ReactNode;
};

export function ListRow({ label, detail, value, icon, onPress, danger, chevron = Boolean(onPress), divider, accessibilityHint, right }: rowProps) {
  const fg = danger ? colors.error : colors.heading;
  const body = (
    <>
      {icon ? <View style={[rowStyles.icon, danger && { backgroundColor: colors.errorSoft }]}><Ionicons accessible={false} name={icon} size={layout.iconMd} color={danger ? colors.error : colors.secondary} /></View> : null}
      <View style={rowStyles.text}>
        <Text style={[rowStyles.label, { color: fg }]}>{label}</Text>
        {detail ? <Text style={rowStyles.detail}>{detail}</Text> : null}
      </View>
      {value ? <Text style={rowStyles.value}>{value}</Text> : null}
      {right}
      {chevron ? <Ionicons accessible={false} name="chevron-forward" size={18} color={colors.secondaryText} /> : null}
    </>
  );
  if (!onPress) return <View style={[rowStyles.row, divider && rowStyles.divider]}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityHint={accessibilityHint} onPress={onPress} style={({ pressed }) => [rowStyles.row, divider && rowStyles.divider, pressed && { backgroundColor: colors.surfacePressed }]}>
      {body}
    </Pressable>
  );
}

const rowStyles = StyleSheet.create({
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: layout.cardPadding, paddingVertical: space.md },
  divider: { borderBottomWidth: 1, borderBottomColor: colors.divider },
  icon: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
  label: { ...type.bodyStrong, ...fw.medium },
  detail: { ...type.secondary, marginTop: 2 },
  value: { ...type.secondary, maxWidth: '45%', textAlign: 'right' },
});
