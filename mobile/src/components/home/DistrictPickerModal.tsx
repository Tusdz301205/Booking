import React, { useEffect, useMemo, useRef, useState } from 'react';
import SelectListSheet from '../SelectListSheet';
import { useLocationFeed } from '../../hooks/useCatalogFeed';
import type { PublicDistrict } from '../../types/catalog';
import { ALL_AREAS, ALL_AREAS_VALUE } from '../../utils/districtSelection';
import { AppButton, Notice, Segmented, TextField } from '../../ui';

interface Props {
  visible: boolean;
  selectedDistrict: PublicDistrict | null;
  selectedWard?: PublicDistrict | null;
  onSelectWard?: (ward: PublicDistrict | null) => void;
  onSelect: (district: PublicDistrict | null) => void;
  onClose: () => void;
}
function DistrictPickerContent({ selectedDistrict, selectedWard, onSelectWard, onSelect, onClose }: Props) {
  const [search, setSearch] = useState(''), [kind, setKind] = useState<'ward' | 'district'>(selectedDistrict || !onSelectWard ? 'district' : 'ward');
  const feed = useLocationFeed(kind, { search: search.trim() || undefined, limit: 20 });
  const byId = useMemo(() => new Map(feed.items.map(district => [district.id, district])), [feed.items, kind]);
  const currentOptions = useRef(byId), alive = useRef(true);
  currentOptions.current = byId;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const options = useMemo(() => [{ value: ALL_AREAS_VALUE, label: ALL_AREAS }, ...feed.items.map(district => ({ value: district.id, label: district.name }))], [feed.items, kind]);
  const select = (id: string) => {
    if (!alive.current || currentOptions.current !== byId) return;
    const choose = kind === 'ward' ? onSelectWard : onSelect;
    if (id === ALL_AREAS_VALUE) onSelect(null);
    else { const district = byId.get(id); if (district) choose?.(district); }
  };
  return (
    <SelectListSheet visible title={onSelectWard ? 'Chọn khu vực' : 'Chọn quận'} options={options} selectedValue={(kind === 'ward' ? selectedWard : selectedDistrict)?.id ?? ALL_AREAS_VALUE} onSelect={select} onClose={onClose} columns={2}
      footer={feed.moreError
        ? <Notice tone="error" message={feed.moreError.message} actionLabel={feed.moreError.status === 409 ? 'Tải lại' : 'Thử lại'} onAction={() => { void (feed.moreError?.status === 409 ? feed.reload() : feed.loadMore()); }} />
        : feed.hasMore ? <AppButton label={feed.isLoadingMore ? 'Đang tải…' : kind === 'ward' ? 'Tải thêm phường / xã' : onSelectWard ? 'Tải thêm quận / huyện' : 'Tải thêm quận'} variant="outline" disabled={feed.isLoadingMore} onPress={() => { void feed.loadMore(); }} /> : undefined}>
      {onSelectWard ? <Segmented value={kind} onChange={value => { setKind(value === 'ward' ? 'ward' : 'district'); setSearch(''); }} options={[{ key: 'ward', label: 'Phường / Xã' }, { key: 'district', label: 'Quận / Huyện' }]} /> : null}
      <TextField label={kind === 'ward' ? 'Tìm phường / xã' : 'Tìm quận'} value={search} onChangeText={setSearch} placeholder="Tên hoặc mã khu vực" icon="search-outline" autoCapitalize="none" />
      {feed.isLoading ? <Notice tone="info" message="Đang tải khu vực…" /> : null}
      {feed.error ? <Notice tone="error" message={feed.error.message} actionLabel="Thử lại" onAction={() => { void feed.reload(); }} /> : null}
      {!feed.isLoading && !feed.error && feed.items.length === 0 ? <Notice tone="neutral" message="Không tìm thấy khu vực phù hợp." /> : null}
    </SelectListSheet>
  );
}
export default function DistrictPickerModal(props: Props) {
  return props.visible ? <DistrictPickerContent {...props} /> : null;
}
