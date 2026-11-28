import React, { useEffect, useRef } from 'react';
import { AppState, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NavigationProp } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AccountStackParamList, SearchTabParamList } from '../navigation/customerTypes';
import type { AuthStackParamList } from '../navigation/authTypes';
import { colors, layout, radius, space, type } from '../theme';
import { useSavedServices } from '../hooks/useSavedServices';
import { useAuth } from '../context/AuthContext';
import { captureApiSession, getApiSession, isApiSessionCurrent } from '../api/client';
import { customerCan } from '../utils/customerSession';
import { formatCatalogPrice } from '../utils/catalogPrice';
import { detailErrorMessage } from '../components/DetailPageStatus';
import { AppButton, EmptyState, IconButton, LoadingState, Notice, ScreenHeader, StatusPill } from '../ui';

type Props = NativeStackScreenProps<AccountStackParamList, 'Favorites'>;
/** Saved items are Services, never salons or combos. */
export default function FavoritesScreen({ navigation }: Props) {
  const auth = useAuth(), focused = useIsFocused(), enabled = auth.phase === 'AUTHENTICATED' && auth.isLoggedIn;
  const flow = useSavedServices(enabled, focused), error = flow.error ?? flow.moreError;
  const lifetime = useRef({ active: true, focused, epoch: 0 }); lifetime.current.focused = focused; const epoch = lifetime.current.epoch;
  useEffect(() => { lifetime.current.active = true; const subscription = AppState.isAvailable === false ? undefined : AppState.addEventListener('change', () => { lifetime.current.epoch++; });
    return () => { lifetime.current.active = false; subscription?.remove(); };
  }, []);
  const login = () => { if (flow.currentView()) navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' }); };
  const recoverLogin = async () => { if (!flow.currentView()) return;
    try { const pending = auth.logout(), signedOut = captureApiSession(); await pending;
      if (lifetime.current.active && lifetime.current.focused && lifetime.current.epoch === epoch && AppState.currentState === 'active' && isApiSessionCurrent(signedOut) && getApiSession() === null)
        navigation.getParent<NativeStackNavigationProp<AuthStackParamList>>()?.navigate('Login', { returnTo: 'previous' });
    } catch { /* AuthContext exposes recovery. */ }
  };
  const grantExpired = enabled && !customerCan(getApiSession(), 'customer.saved');
  return <View style={styles.screen}>
    <ScreenHeader title="Dịch vụ đã lưu" onBack={() => { if (flow.currentView()) navigation.goBack(); }} />
    {!focused || AppState.currentState !== 'active' ? null : !enabled || flow.phase === 'SUSPENDED' ? auth.phase === 'GUEST' ?
      <EmptyState icon="person-circle-outline" title="Đăng nhập để xem dịch vụ đã lưu" actionLabel="Đăng nhập" onAction={login} /> : grantExpired ?
        <Notice tone="warning" title="Phiên khách hàng cần xác minh lại" message="Quyền xem dịch vụ đã lưu đã hết hạn." actionLabel="Đăng nhập lại" onAction={recoverLogin} /> :
        <Notice tone={auth.phase === 'RECOVERY' ? 'warning' : 'info'} title="Chưa thể xem dịch vụ đã lưu" message={auth.error || 'Đang xác minh phiên đăng nhập.'} actionLabel={auth.canRetry ? 'Thử lại phiên' : undefined}
          onAction={() => { if (flow.currentView()) void auth.retryRestore().catch(() => {}); }} /> :
      flow.busy && flow.items.length === 0 ? <LoadingState message="Đang tải dịch vụ đã lưu…" /> : error ?
        <EmptyState icon="cloud-offline-outline" title="Không tải được dịch vụ đã lưu" message={detailErrorMessage(error)} actionLabel="Thử lại" onAction={flow.reload} /> :
        <FlatList data={flow.items} keyExtractor={item => item.id} contentContainerStyle={styles.content} refreshing={flow.phase === 'LOADING'} onRefresh={flow.reload}
          ListHeaderComponent={flow.warning ? <Notice tone="warning" message={flow.warning} style={styles.notice} actionLabel="Tải lại" onAction={flow.reload} /> : null}
          ListEmptyComponent={<EmptyState icon="heart-outline" title="Chưa có dịch vụ đã lưu" message="Chạm biểu tượng trái tim ở một dịch vụ để lưu lại." actionLabel="Tìm dịch vụ"
            onAction={() => { if (flow.currentView()) navigation.getParent<NavigationProp<SearchTabParamList>>()?.navigate('TimKiem'); }} />}
          renderItem={({ item }) => {
            const entry = flow.entryFor(item), available = flow.canOpen(item), unavailable = entry?.phase === 'UNAVAILABLE', name = unavailable ? 'Dịch vụ không còn hiển thị' : item.service.name;
            const pending = flow.busy || !entry || entry.phase === 'LOADING' || entry.phase === 'MUTATING' || entry.phase === 'UNCERTAIN' || entry.isRefreshing;
            return <View style={styles.card}>
              <Pressable accessibilityRole="button" accessibilityLabel={`${name}${unavailable ? '' : `, ${item.branch.name}`}. ${available ? 'Xem cơ sở' : 'Tạm không khả dụng'}`}
                disabled={!available} onPress={() => { if (flow.canOpen(item)) navigation.getParent<NavigationProp<SearchTabParamList>>()?.navigate('DiaDiem', { screen: 'VenueDetail', params: { venueId: item.service.branchId, serviceId: item.serviceId } }); }}
                style={({ pressed }) => [styles.cardMain, pressed && { backgroundColor: colors.surfacePressed }]}>
                <Text style={styles.name}>{name}</Text><Text style={styles.meta}>{unavailable ? 'Cơ sở đã cập nhật' : item.branch.name}</Text>
                <View style={styles.footer}><Text style={styles.price}>{unavailable ? 'Chưa có giá' : formatCatalogPrice(item.service.price)}</Text>
                  <StatusPill label={available ? 'Đang nhận lịch' : pending ? 'Đang kiểm tra…' : 'Tạm không khả dụng'} tone={available ? 'success' : 'neutral'} icon={available ? 'checkmark-circle-outline' : 'pause-circle-outline'} />
                </View>
              </Pressable>
              <IconButton icon={entry?.phase === 'ERROR' ? 'refresh-outline' : 'heart'} label={entry?.phase === 'ERROR' ? `Thử lại trạng thái lưu ${name}` : `Bỏ lưu ${name}`} color={colors.primary} disabled={pending}
                onPress={() => { void flow.remove(item); }} style={styles.remove} />
            </View>;
          }}
          ListFooterComponent={flow.hasMore ? <AppButton variant="ghost" label={flow.busy ? 'Đang tải…' : 'Xem thêm'} disabled={flow.busy} loading={flow.busy} onPress={flow.loadMore} /> : null} />}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: layout.gutter, paddingBottom: space.xxxl, flexGrow: 1 },
  hint: { ...type.secondary, marginVertical: space.md },
  notice: { marginVertical: space.md },
  card: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, marginBottom: space.md, overflow: 'hidden' },
  cardMain: { flex: 1, minWidth: 0, padding: space.lg, gap: space.xs },
  name: { ...type.h3 },
  meta: { ...type.secondary },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
  price: { ...type.price, color: colors.primary },
  remove: { margin: space.xs },
});
