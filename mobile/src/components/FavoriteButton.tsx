import React, { useMemo } from 'react';
import { Alert, type StyleProp, type ViewStyle } from 'react-native';
import { useFavorite } from '../hooks/useFavorite';
import { IconButton } from '../ui';
import { colors } from '../theme';
import { ApiError, SessionChangedError } from '../utils/requestError';

type Props = Readonly<{ serviceId: string; name: string; onLoginRequired: () => void; style?: StyleProp<ViewStyle> }>;
export default function FavoriteButton({ serviceId, name, onLoginRequired, style }: Props) {
  const favorite = useFavorite(serviceId), pending = useMemo(() => ({ current: false }), [favorite.bindingKey]);
  const icon = favorite.guest ? 'bookmark-outline' : favorite.error ? 'refresh-outline' : favorite.pending && favorite.saved === undefined ? 'hourglass-outline'
    : favorite.saved === true ? 'bookmark' : 'bookmark-outline';
  const label = favorite.guest ? `Đăng nhập để lưu ${name}` : favorite.error ? `Thử lại trạng thái lưu ${name}` : favorite.unavailable ? `Dịch vụ ${name} hiện không thể lưu`
    : favorite.pending ? `Đang kiểm tra hoặc cập nhật trạng thái lưu ${name}` : favorite.saved ? `Bỏ lưu ${name}` : `Lưu ${name}`;
  const press = () => {
    if (pending.current || !favorite.isCurrent() || !favorite.canPress) return;
    if (favorite.guest) { pending.current = true; try { onLoginRequired(); } finally { void Promise.resolve().then(() => { pending.current = false; }); } return; }
    if (favorite.error?.retryAt != null && favorite.error.retryAt > Date.now()) {
      Alert.alert('Thử lại sau', `Vui lòng chờ khoảng ${Math.ceil((favorite.error.retryAt - Date.now()) / 1000)} giây.`); return;
    }
    pending.current = true;
    const job = favorite.error ? favorite.retry().then(() => undefined) : favorite.toggle();
    void job.then(result => {
      if (result?.outcome === 'RECONCILED' && favorite.isCurrent()) Alert.alert('Đã kiểm tra lại trạng thái lưu', result.saved === null
        ? 'Dịch vụ hiện không còn khả dụng.' : result.saved ? 'Dịch vụ hiện đang được lưu.' : 'Dịch vụ hiện không được lưu.');
    }).catch(reason => {
      if (favorite.isCurrent() && !(reason instanceof SessionChangedError)) Alert.alert('Không thể cập nhật dịch vụ đã lưu',
        reason instanceof ApiError ? reason.message : 'Vui lòng thử lại.');
    }).finally(() => { pending.current = false; });
  };
  return <IconButton icon={icon} label={label} selected={favorite.saved} color={colors.primary} disabled={!favorite.canPress} onPress={press} style={style} />;
}
