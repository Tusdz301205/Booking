import React, { useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { captureApiSession, isApiSessionCurrent } from '../api/client';
import { reviewPhotoFile, uploadReviewPhoto, type ReviewPhotoFile } from '../api/reviewPhotos';
import { colors, layout, radius, space, type } from '../theme';
import { AppButton } from '../ui';

export type ReviewPhotoDraft = Readonly<{ id: string; uri?: string }>;
type Props = {
  bookingId: string; visible: boolean; locked: boolean; value: readonly ReviewPhotoDraft[];
  canUpload: () => boolean; onChange: (photos: readonly ReviewPhotoDraft[]) => void; onBusy: (busy: boolean) => void; onPending?: (pending: boolean) => void;
};
export default function ReviewPhotoPicker(props: Props) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [selected, setSelected] = useState<ReviewPhotoFile | undefined>();
  const [preview, setPreview] = useState<string | null>(null);
  const picking = useRef(false);
  const live = useRef({ active: true, props }), flight = useRef<AbortController | null>(null), ticket = useRef(0);
  live.current.props = props;
  useEffect(() => {
    live.current.active = true;
    return () => { live.current.active = false; ++ticket.current; flight.current?.abort(); };
  }, []);
  useEffect(() => {
    if (!props.visible) { picking.current = false; ++ticket.current; flight.current?.abort(); flight.current = null; setBusy(false); setSelected(undefined); setPreview(null); setError(''); props.onBusy(false); props.onPending?.(false); }
  }, [props.visible, props.bookingId]);
  const editable = () => live.current.active && live.current.props.visible && !live.current.props.locked;
  const upload = async (file: ReviewPhotoFile) => {
    const latest = live.current.props;
    if (!editable() || flight.current || latest.value.length >= 5) return;
    if (!latest.canUpload()) { setError('Thông tin lịch hẹn đang cập nhật. Bấm “Tải lại ảnh đã chọn” khi đã tải xong.'); return; }
    const lease = captureApiSession(), version = ++ticket.current, controller = new AbortController();
    flight.current = controller; setBusy(true); latest.onBusy(true); setError('');
    const valid = () => editable() && ticket.current === version && isApiSessionCurrent(lease);
    let timer: ReturnType<typeof setTimeout>;
    const deadline = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('Đã hết thời gian tải ảnh.')); }, 30000); });
    try {
      const photo = await Promise.race([uploadReviewPhoto(latest.bookingId, file, controller.signal), deadline]);
      if (!valid() || !live.current.props.canUpload()) return;
      live.current.props.onChange([...live.current.props.value, { id: photo.id, uri: file.uri }]); setSelected(undefined); live.current.props.onPending?.(false);
    } catch {
      if (valid()) setError('Chưa tải được ảnh. Bạn có thể thử lại hoặc bỏ ảnh đã chọn để tiếp tục.');
    } finally {
      clearTimeout(timer!);
      if (flight.current === controller) flight.current = null;
      if (valid()) { setBusy(false); live.current.props.onBusy(false); }
    }
  };
  const pick = async () => {
    if (!editable() || picking.current || busy || flight.current || live.current.props.value.length >= 5) return;
    const lease = captureApiSession(), version = ++ticket.current; picking.current = true;
    setBusy(true); live.current.props.onBusy(true); setError('');
    const valid = () => editable() && ticket.current === version && isApiSessionCurrent(lease);
    try {
      const picker = await import('expo-image-picker');
      const result = await picker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85, allowsMultipleSelection: false });
      if (!valid() || result.canceled) return;
      const asset = result.assets[0];
      const mimeType = asset.mimeType ?? (/\.png$/i.test(asset.uri) ? 'image/png' : /\.webp$/i.test(asset.uri) ? 'image/webp' : 'image/jpeg');
      const file = reviewPhotoFile({ uri: asset.uri, name: asset.fileName ?? 'review.jpg', mimeType, size: asset.fileSize });
      setSelected(file); live.current.props.onPending?.(true);
      // Release the picker before acquiring the upload; parent guards are read afresh.
      picking.current = false; setBusy(false); live.current.props.onBusy(false);
      await upload(file);
    } catch (reason) {
      if (valid()) setError(reason instanceof Error ? reason.message : 'Không mở được thư viện ảnh. Vui lòng thử lại.');
    } finally {
      if (valid() && !flight.current) { picking.current = false; setBusy(false); live.current.props.onBusy(false); }
    }
  };
  return <View style={styles.section}>
    <View style={styles.heading}><Text style={styles.title}>Ảnh đánh giá</Text><Text style={styles.hint}>{props.value.length}/5 · Không bắt buộc</Text></View>
    <Text style={styles.hint}>Chia sẻ hình ảnh trải nghiệm. Ảnh sẽ được công khai cùng đánh giá sau khi gửi. JPG, PNG, WebP · tối đa 8 MB/ảnh.</Text>
    {props.value.length ? <ScrollView horizontal contentContainerStyle={styles.photos} showsHorizontalScrollIndicator={false}>{props.value.map((photo, index) => <View key={photo.id} style={styles.photo}>
      {photo.uri ? <Pressable accessibilityRole="button" accessibilityLabel={`Xem ảnh đánh giá ${index + 1}`} style={styles.image} onPress={() => { if (editable()) setPreview(photo.uri!); }}><Image source={{ uri: photo.uri }} style={styles.image} /></Pressable> : <Ionicons name="image-outline" size={30} color={colors.primary} />}
      <Pressable accessibilityRole="button" accessibilityLabel={`Bỏ ảnh đánh giá ${index + 1}`} disabled={busy || props.locked} style={styles.remove} onPress={() => { if (editable() && !busy) live.current.props.onChange(live.current.props.value.filter(row => row.id !== photo.id)); }}><Ionicons name="close" size={18} color={colors.onPrimary} /></Pressable>
    </View>)}</ScrollView> : null}
    {preview && props.value.some(photo => photo.uri === preview) ? <View style={styles.previewBox}><Image source={{ uri: preview }} resizeMode="contain" style={styles.preview} /><AppButton compact variant="ghost" label="Thu gọn ảnh" onPress={() => setPreview(null)} /></View> : null}
    {selected ? <View style={styles.pending}><Image source={{ uri: selected.uri }} style={styles.thumbnail} /><Text style={styles.pendingText}>{busy ? 'Đang tải ảnh…' : 'Ảnh đã chọn chưa được đính kèm'}</Text></View> : null}
    {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
    {selected && !busy ? <View style={styles.heading}><AppButton compact variant="outline" label="Tải lại ảnh đã chọn" onPress={() => void upload(selected)} /><AppButton compact variant="ghost" label="Bỏ ảnh đã chọn" onPress={() => { if (editable()) { setSelected(undefined); setError(''); live.current.props.onPending?.(false); } }} /></View> : <AppButton compact variant="outline" icon="images-outline" label={busy ? 'Đang xử lý ảnh…' : 'Thêm ảnh'} disabled={busy || props.locked || props.value.length >= 5} onPress={() => void pick()} />}
  </View>;
}
const styles = StyleSheet.create({
  section: { gap: space.sm, paddingVertical: space.lg }, heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  title: { ...type.secondaryStrong, color: colors.heading }, hint: { ...type.caption }, photos: { gap: space.md, paddingVertical: space.sm },
  photo: { width: 100, height: 100, borderRadius: radius.md, backgroundColor: colors.surfaceMuted, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  image: { width: '100%', height: '100%' }, remove: { position: 'absolute', top: 0, right: 0, width: layout.touch, height: layout.touch, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.scrim, borderBottomLeftRadius: radius.md },
  previewBox: { gap: space.sm, backgroundColor: colors.surfaceMuted, borderRadius: radius.md, padding: space.sm }, preview: { width: '100%', height: 240 },
  error: { ...type.caption, color: colors.error }, pending: { flexDirection: 'row', alignItems: 'center', gap: space.md }, thumbnail: { width: 48, height: 48, borderRadius: radius.sm }, pendingText: { ...type.caption, flex: 1 },
});
