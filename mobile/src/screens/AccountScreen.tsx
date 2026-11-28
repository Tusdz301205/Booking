import { chatIntent } from '../navigation/chatIntent';
import React, { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import type { NavigationProp } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AccountStackParamList, SearchTabParamList } from '../navigation/customerTypes';
import { TAB_BAR_CLEARANCE } from '../navigation/customerTypes';
import { colors, fonts, fw, layout, radius, space, tones, type, type Tone } from '../theme';
import { useAuth } from '../context/AuthContext';
import { useAccountActions, useAccountSummary } from '../hooks/useAccountSummary';
import { editorial } from '../components/editorialArt';
import BrandLogo from '../components/BrandLogo';
import SelectListSheet from '../components/SelectListSheet';
import { Card, ListRow } from '../ui/AccountFields';
import { detailErrorMessage } from '../components/DetailPageStatus';
import { AppButton, BrandGradient, LoadingState, Notice, StatusBarShade, useStatusBarShade } from '../ui';

type Props = NativeStackScreenProps<AccountStackParamList, 'AccountMain'>;
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => word[0]?.toUpperCase() ?? '').join('');
export default function AccountScreen({ navigation }: Props) {
  const insets = useSafeAreaInsets(), auth = useAuth(), focused = useIsFocused();
  const flow = useAccountSummary(auth.phase === 'AUTHENTICATED' && auth.isLoggedIn, focused), actions = useAccountActions(flow, auth, focused, navigation);
  const guestShade = useStatusBarShade(150), shade = useStatusBarShade(96), [language, setLanguage] = useState<object | null>(null);
  if (!flow.foreground) return <View style={styles.screen} />;
  if (auth.isRestoring) return <View style={styles.screen}><LoadingState message="Đang khôi phục phiên đăng nhập…" /></View>;
  if (auth.phase === 'GUEST') return <View style={styles.screen}>
    <ScrollView contentContainerStyle={styles.guestScroll} showsVerticalScrollIndicator={false} onScroll={event => actions.run(() => guestShade.onScroll(event), false)} scrollEventThrottle={16}>
      <View style={[styles.guestHero, { paddingTop: insets.top + space.xl }]}>
        <Image source={editorial.invitation} accessible={false} style={styles.guestImage} resizeMode="cover" />
        <LinearGradient pointerEvents="none" colors={['rgba(48,41,31,0.70)', 'rgba(48,41,31,0.96)']} style={styles.guestVeil} />
        <BrandLogo style={brandLayout.guest} /><Text accessibilityRole="header" style={styles.guestTitle}>Chăm sóc mình, theo cách của mình.</Text>
        <Text style={styles.guestCopy}>Đăng nhập để theo dõi lịch hẹn, lưu dịch vụ yêu thích và cập nhật hồ sơ.</Text>
      </View>
      <View style={styles.guestBody}>{auth.error ? <Notice tone="warning" title="Thông báo phiên đăng nhập" message={auth.error} /> : null}
        <AppButton label="Đăng nhập" onPress={() => actions.login()} /><AppButton variant="outline" label="Tạo tài khoản khách hàng" onPress={() => actions.login(true)} />
        <Text style={styles.guestHint}>Bạn vẫn có thể khám phá dịch vụ mà chưa cần đăng nhập. Đăng ký doanh nghiệp thực hiện trên phiên bản web.</Text>
        <Card padded={false}><ListRow icon="help-circle-outline" label="Trung tâm hỗ trợ" onPress={() => actions.run(() => navigation.navigate('Support'), false)} /></Card>
      </View>
    </ScrollView><StatusBarShade visible={guestShade.shaded} />
  </View>;
  if (!flow.user) return <View style={styles.screen}><Notice tone="warning" title="Chưa thể xem tài khoản" message={auth.error || 'Phiên khách hàng đang được xác minh hoặc đã hết quyền.'}
    actionLabel={auth.canRetry ? 'Thử lại phiên' : 'Đăng nhập lại'} onAction={() => { if (!flow.currentView()) return; if (auth.canRetry) void auth.retryRestore().catch(() => {}); else void actions.recover(); }} /></View>;
  const user = flow.user, error = flow.stats.error ?? flow.saved.error;
  const upcoming = flow.upcoming === null ? flow.stats.phase === 'ERROR' ? 'Chưa tải được' : 'Đang tải…' : flow.upcoming ? `${flow.upcoming} sắp tới` : 'Xem lịch';
  const saved = flow.savedTotal === null ? flow.saved.phase === 'ERROR' ? 'Chưa tải được' : 'Đang tải…' : flow.savedTotal ? `${flow.savedTotal} dịch vụ` : 'Dịch vụ';
  return <View style={styles.screen}>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll} onScroll={event => actions.run(() => shade.onScroll(event))} scrollEventThrottle={16}>
      <BrandGradient decor style={[styles.hero, { paddingTop: insets.top + space.lg }]}>
        <Text accessibilityRole="header" style={styles.heroTitle}>Tài khoản</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`${user.fullName}. Xem và sửa hồ sơ`} onPress={() => actions.run(() => navigation.navigate('Profile'))} style={({ pressed }) => [styles.profile, pressed && { opacity: 0.9 }]}>
          <View style={styles.avatar}><Text style={styles.avatarText}>{initials(user.fullName)}</Text></View><View style={styles.flex}><Text style={styles.name}>{user.fullName}</Text><Text style={styles.email} numberOfLines={1}>{user.email}</Text></View>
          <View style={styles.edit}><Ionicons accessible={false} name="create-outline" size={18} color={colors.white} /></View>
        </Pressable>
      </BrandGradient>
      <View style={styles.tiles}>
        <Tile tone="brand" icon="wallet-outline" label="Ví GlowMe" value="Nạp và xem lịch sử" onPress={() => actions.run(() => navigation.navigate('Wallet'))} />
        <Tile tone="request" icon="calendar" label="Lịch hẹn" value={upcoming} onPress={() => actions.run(() => navigation.getParent<NavigationProp<SearchTabParamList>>()?.navigate('LichHen'))} />
        <Tile tone="brand" icon="heart" label="Đã lưu" value={saved} onPress={() => actions.run(() => navigation.navigate('Favorites'))} />
        <Tile tone="warning" icon="chatbubbles" label="Tin nhắn" value="Chat với chi nhánh" onPress={() => actions.run(() => navigation.getParent<NavigationProp<SearchTabParamList>>()?.navigate('TinNhan', { screen: 'ChatInbox', params: chatIntent() }))} />
        <Tile tone="warning" icon="notifications" label="Thông báo" value="Xem tất cả" onPress={() => actions.run(() => navigation.navigate('Messages'))} />
      </View>
      <View style={styles.body}>
        {error ? <Notice tone="warning" title="Chưa tải được thống kê tài khoản" message={detailErrorMessage(error)} actionLabel="Thử lại" onAction={flow.reload} /> : null}
        <Text accessibilityRole="header" style={styles.groupTitle}>Cài đặt và hỗ trợ</Text>
        <Card padded={false}><ListRow icon="person-outline" label="Hồ sơ và địa chỉ" onPress={() => actions.run(() => navigation.navigate('Profile'))} divider />
          <ListRow icon="settings-outline" label="Cài đặt và bảo mật" onPress={() => actions.run(() => navigation.navigate('Settings'))} divider />
          <ListRow icon="language-outline" label="Ngôn ngữ" value="Tiếng Việt" onPress={() => actions.run(() => setLanguage(flow.binding))} divider />
          <ListRow icon="help-circle-outline" label="Hỗ trợ" onPress={() => actions.run(() => navigation.navigate('Support'))} />
        </Card>
        <AppButton variant="outline" icon="log-out-outline" label="Đăng xuất" onPress={actions.logout} style={styles.logout} /><Text style={styles.version}>Phiên bản 1.0</Text>
      </View>
    </ScrollView><StatusBarShade visible={shade.shaded} />
    <SelectListSheet visible={language === flow.binding} title="Ngôn ngữ" options={['Tiếng Việt (Việt Nam)']} selectedValue="Tiếng Việt (Việt Nam)" columns={1}
      onSelect={() => actions.run(() => setLanguage(null))} onClose={() => actions.run(() => setLanguage(null))} />
  </View>;
}
function Tile({ tone, icon, label, value, onPress }: { tone: Tone; icon: keyof typeof Ionicons.glyphMap; label: string; value: string; onPress: () => void }) {
  const palette = tones[tone];
  return <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${value}`} onPress={onPress} style={({ pressed }) => [styles.tile, { backgroundColor: palette.bg }, pressed && { opacity: 0.85 }]}>
    <View style={[styles.tileIcon, { backgroundColor: colors.surface }]}><Ionicons accessible={false} name={icon} size={20} color={palette.fg} /></View><Text style={[styles.tileLabel, { color: palette.fg }]}>{label}</Text><Text style={styles.tileValue}>{value}</Text>
  </Pressable>;
}

const brandLayout = StyleSheet.create({ guest: { marginBottom: space.lg } });
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1, minWidth: 0 },
  guestScroll: { flexGrow: 1, paddingBottom: TAB_BAR_CLEARANCE },
  guestHero: { paddingHorizontal: layout.gutter + space.sm, paddingBottom: space.xxxl, borderBottomLeftRadius: radius.sheet, borderBottomRightRadius: radius.sheet, overflow: 'hidden', backgroundColor: colors.secondary },
  guestImage: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, width: undefined, height: undefined },
  guestVeil: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  guestEyebrow: { ...type.overline, color: colors.accentFill, marginBottom: space.lg },
  guestTitle: { ...type.display, color: colors.white },
  guestCopy: { ...type.body, color: colors.secondarySoft, marginTop: space.md },
  guestBody: { paddingHorizontal: layout.gutter, paddingTop: space.xxl, gap: space.md },
  guestHint: { ...type.secondary, textAlign: 'center', marginVertical: space.sm },
  scroll: { paddingBottom: TAB_BAR_CLEARANCE + space.lg },
  hero: { paddingHorizontal: layout.gutter, paddingBottom: space.xxxl + space.lg, borderBottomLeftRadius: radius.sheet, borderBottomRightRadius: radius.sheet },
  heroTitle: { ...type.h1, color: colors.white, marginBottom: space.lg },
  profile: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  avatar: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.accentFill, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'rgba(255,255,255,0.6)' },
  avatarText: { fontFamily: fonts.bold, fontSize: 20, lineHeight: 26, color: colors.secondary },
  name: { ...type.h2, color: colors.white },
  email: { ...type.secondary, color: colors.secondarySoft },
  edit: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingHorizontal: layout.gutter, marginTop: -space.xxxl },
  tile: { flexGrow: 1, flexBasis: '45%', minWidth: 0, minHeight: 112, borderRadius: radius.lg, padding: space.md, gap: space.xs, borderWidth: 2, borderColor: colors.surface },
  tileIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginBottom: space.xs },
  tileLabel: { ...type.secondaryStrong, ...fw.bold },
  tileValue: { ...type.caption, color: colors.body },
  body: { paddingHorizontal: layout.gutter, gap: space.sm },
  groupTitle: { ...type.overline, marginTop: space.xl, marginBottom: space.xs },
  logout: { marginTop: space.xl },
  version: { ...type.caption, textAlign: 'center', marginTop: space.sm },
});
