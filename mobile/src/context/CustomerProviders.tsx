import React from 'react';
import { DistrictProvider, useDistrict } from './DistrictContext';
import { FavoritesProvider } from './FavoritesContext';
import DistrictPickerModal from '../components/home/DistrictPickerModal';

function Sheets() {
  const district = useDistrict();
  return <DistrictPickerModal visible={district.isPickerVisible} selectedDistrict={district.selection} selectedWard={district.wardSelection} onSelectWard={district.selectWard}
    onSelect={district.selectDistrict} onClose={district.closePicker} />;
}
export default function CustomerProviders({ children }: { children: React.ReactNode }) {
  return <DistrictProvider><FavoritesProvider>{children}<Sheets /></FavoritesProvider></DistrictProvider>;
}
