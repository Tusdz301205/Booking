import React, { createContext, useContext, useMemo, useState } from 'react';
import type { PublicDistrict, PublicWard } from '../types/catalog';
import { ALL_AREAS, districtSelection } from '../utils/districtSelection';
interface DistrictContextValue {
  selectedDistrict: string; selectedDistrictId: string | undefined; selection: PublicDistrict | null;
  selectedWardId: string | undefined; wardSelection: PublicWard | null; selectedLocationLabel: string;
  isPickerVisible: boolean; openPicker: () => void; closePicker: () => void;
  selectDistrict: (district: PublicDistrict | null) => void; selectWard: (ward: PublicWard | null) => void;
}
const DistrictContext = createContext<DistrictContextValue | undefined>(undefined);
export function DistrictProvider({ children }: { children: React.ReactNode }) {
  const [selection, setSelection] = useState<PublicDistrict | null>(null), [wardSelection, setWardSelection] = useState<PublicWard | null>(null);
  const [isPickerVisible, setPickerVisible] = useState(false);
  const actions = useMemo(() => ({ openPicker: () => setPickerVisible(true), closePicker: () => setPickerVisible(false),
    selectDistrict: (district: PublicDistrict | null) => { const safe = districtSelection(district); setSelection(safe); setWardSelection(null); setPickerVisible(false); },
    selectWard: (ward: PublicWard | null) => { const safe = districtSelection(ward); setWardSelection(safe); setSelection(null); setPickerVisible(false); } }), []);
  const value = useMemo<DistrictContextValue>(() => ({ selectedDistrict: selection?.name ?? ALL_AREAS, selectedDistrictId: selection?.id, selection,
    selectedWardId: wardSelection?.id, wardSelection, selectedLocationLabel: wardSelection?.name ?? selection?.name ?? ALL_AREAS, isPickerVisible, ...actions }), [selection, wardSelection, isPickerVisible, actions]);
  return <DistrictContext.Provider value={value}>{children}</DistrictContext.Provider>;
}
export function useDistrict() { const context = useContext(DistrictContext); if (!context) throw new Error('useDistrict must be used within a DistrictProvider'); return context; }
