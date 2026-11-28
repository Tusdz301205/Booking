// Reviewable staging/apply workflow for LOGIC-005. Never touches the Mobile Git
// index or DB. --apply requires both unchanged source hashes and unchanged index.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),mobile=fs.realpathSync(path.resolve(root,'../../Mobile/beauty-booking-mobile'));
const dir=path.join(root,'.local/logic005'),stage=path.join(dir,'mobile-proposal'),manifestPath=path.join(dir,'manifest.json');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const indexHash=()=>hash(fs.readFileSync(path.join(mobile,'.git/index')));
const read=file=>fs.readFileSync(path.join(stage,file),'utf8').replaceAll('\r\n','\n');
const write=(file,text)=>{fs.mkdirSync(path.dirname(path.join(stage,file)),{recursive:true});fs.writeFileSync(path.join(stage,file),text);};
const change=(file,from,to,count=1)=>{let text=read(file);assert.equal(text.split(from).length-1,count,'Unexpected source: '+file+' '+from);write(file,text.replaceAll(from,to));};
if(process.argv[2]==='--apply'){
 const m=JSON.parse(fs.readFileSync(manifestPath,'utf8'));assert.equal(m.mobile,mobile);assert.equal(m.indexHash,indexHash(),'Mobile index changed; stop without writing');
 for(const item of m.files){const dest=path.resolve(mobile,item.file);assert.ok(dest.startsWith(mobile+path.sep+'src'+path.sep));assert.ok(fs.realpathSync(path.dirname(dest)).startsWith(mobile+path.sep));assert.equal(fs.existsSync(dest)?hash(fs.readFileSync(dest)):null,item.before,'Mobile source changed: '+item.file);assert.equal(hash(fs.readFileSync(path.join(stage,item.file))),item.after,'Proposal changed: '+item.file);}
 const applied=[];
 try{for(const item of m.files){fs.copyFileSync(path.join(stage,item.file),path.join(mobile,item.file));applied.push(item);}assert.equal(indexHash(),m.indexHash);m.appliedAt=new Date().toISOString();fs.writeFileSync(manifestPath,JSON.stringify(m,null,2));console.log(JSON.stringify({applied:applied.length,indexUnchanged:true}));}
 catch(error){for(const item of applied.reverse()){const dest=path.join(mobile,item.file);if(hash(fs.readFileSync(dest))===item.after){if(item.before)fs.copyFileSync(path.join(dir,'before',item.file),dest);else fs.unlinkSync(dest);}}throw error;}
 process.exit(0);
}
assert.equal(process.argv[2],'--prepare','Use --prepare or --apply');
fs.mkdirSync(stage,{recursive:true});
fs.cpSync(path.join(mobile,'src'),path.join(stage,'src'),{recursive:true});
for(const file of ['package.json','tsconfig.json'])fs.copyFileSync(path.join(mobile,file),path.join(stage,file));
if(!fs.existsSync(path.join(stage,'node_modules')))fs.symlinkSync(path.join(mobile,'node_modules'),path.join(stage,'node_modules'),'junction');

change('src/types/catalog.ts','districtId?: string; categoryId?: string','districtId?: string; wardId?: string; categoryId?: string');
change('src/types/catalog.ts','categoryId?: string; districtId?: string;','categoryId?: string; districtId?: string; wardId?: string;');
change('src/types/catalog.ts','export type PublicBranch =','export type PublicWard = PublicDistrict;\nexport type CatalogArea = Readonly<{ districtId: string | null; districtName: string | null; wardId?: string | null; wardName?: string | null }>;\nexport type PublicBranch =');
change('src/types/catalog.ts','district: PublicLocation;','district: PublicLocation | null; ward?: PublicLocation | null;');
write('src/utils/catalogLocation.ts',`import type { CatalogArea, PublicBranch } from '../types/catalog';
import { catalogId, invalidCatalog, requiredText } from './catalogContract';

export function viewArea(value: { districtId: unknown; districtName: unknown; wardId?: unknown; wardName?: unknown }): CatalogArea {
  const districtId = value.districtId === null ? null : catalogId(value.districtId), wardId = value.wardId == null ? null : catalogId(value.wardId);
  if (!districtId && !wardId) invalidCatalog();
  return Object.freeze({ districtId, districtName: districtId ? requiredText(value.districtName) : null,
    ...(wardId ? { wardId, wardName: requiredText(value.wardName) } : {}) });
}
export function branchArea(branch: PublicBranch): CatalogArea {
  return viewArea({ districtId: branch.district?.id ?? null, districtName: branch.district?.name ?? null, wardId: branch.ward?.id, wardName: branch.ward?.name });
}
export const areaLabel = (value: { wardName?: string | null; districtName?: string | null }) => value.wardName || value.districtName || 'Chưa cập nhật khu vực';
`);
change('src/api/catalog.ts',"['districtId', 'categoryId']","['districtId', 'wardId', 'categoryId']");
change('src/api/catalog.ts',"'categoryId', 'districtId']","'categoryId', 'districtId', 'wardId']");
change('src/api/catalog.ts','  return Object.freeze({ id: catalogId(row.id), businessId: catalogId(row.businessId), name: requiredText(row.name),\n    address: requiredText(row.address), timezone: requiredText(row.timezone), district: location(row.district) });',`  const currentDistrict = row.district === null ? null : location(row.district), ward = row.ward == null ? null : location(row.ward);
  if (!currentDistrict && !ward) invalidCatalog();
  return Object.freeze({ id: catalogId(row.id), businessId: catalogId(row.businessId), name: requiredText(row.name),
    address: requiredText(row.address), timezone: requiredText(row.timezone), district: currentDistrict, ...(row.ward === undefined ? {} : { ward }) });`);
change('src/api/catalog.ts','  services: async',`  wards: async (input: DistrictQuery = {}) => {
    const query = catalogQuery(input, ['provinceId']);
    return page('/locations/wards', query, value => { const item = district(value); sameId(item.provinceId, query.provinceId); return item; });
  },
  services: async`);
change('src/api/catalogSearch.ts',"'categoryId', 'districtId']","'categoryId', 'districtId', 'wardId']");
change('src/api/catalogSearch.ts','branch.district.id !== query.districtId','branch.district?.id !== query.districtId');
change('src/api/catalogSearch.ts','branch.district?.id !== query.districtId))','branch.district?.id !== query.districtId) || (query.wardId !== undefined && branch.ward?.id !== query.wardId))');
change('src/context/publicCatalog.ts',"'categoryId', 'districtId']","'categoryId', 'districtId', 'wardId']");
change('src/context/publicCatalog.ts',"['districtId', 'categoryId']","['districtId', 'wardId', 'categoryId']");
change('src/context/publicCatalog.ts','export function normalizeServiceFilters',`export const createWardFeed = (initial: unknown = {}) => createCatalogFeed<PublicDistrict, FeedFilters>({
  initial, normalize: normalizeDistrictFilters, load: catalogApi.wards,
});
export function normalizeServiceFilters`);
change('src/hooks/useCatalogFeed.ts','createBusinessFeed, createCategoryFeed,','createWardFeed, createBusinessFeed, createCategoryFeed,');
write('src/hooks/useCatalogFeed.ts',read('src/hooks/useCatalogFeed.ts')+`\nexport const useLocationFeed = (kind: 'ward' | 'district', filters: Omit<DistrictQuery, 'page'> = {}) => usePublicFeed<PublicDistrict>(kind === 'ward' ? createWardFeed : createDistrictFeed, normalizeDistrictFilters, filters);\n`);
for(const file of ['src/types/catalogView.ts','src/types/comboView.ts','src/types/expertSearch.ts']){
 write(file,"import type { CatalogArea } from './catalog';\n"+read(file));
 change(file,'districtId: string; districtName: string;', '',file.endsWith('catalogView.ts')?2:1);
 if(file.endsWith('catalogView.ts')){change(file,'export type CatalogServiceRow = Readonly<{','export type CatalogServiceRow = CatalogArea & Readonly<{');change(file,'export type SearchVenue = Readonly<{','export type SearchVenue = CatalogArea & Readonly<{');}
 else if(file.endsWith('comboView.ts'))change(file,'PublicCombo & Readonly<{','PublicCombo & CatalogArea & Readonly<{');
 else change(file,'export type ExpertVenue = Readonly<{','export type ExpertVenue = CatalogArea & Readonly<{');
}
change('src/mappers/catalog.ts',"import { formatCatalogPrice }", "import { branchArea } from '../utils/catalogLocation';\nimport { formatCatalogPrice }");
change('src/mappers/catalog.ts','districtId: branch.district.id, districtName: branch.district.name,','...branchArea(branch),');
change('src/mappers/catalog.ts','group.first.districtName !== row.districtName)','group.first.districtName !== row.districtName || (group.first.wardId ?? null) !== (row.wardId ?? null) || (group.first.wardName ?? null) !== (row.wardName ?? null))');
change('src/mappers/catalog.ts','districtName: first.districtName, logoText:','districtName: first.districtName, ...(first.wardId ? { wardId: first.wardId, wardName: first.wardName } : {}), logoText:');
change('src/mappers/combos.ts',"import { formatCatalogPrice }","import { branchArea } from '../utils/catalogLocation';\nimport { formatCatalogPrice }");
change('src/mappers/combos.ts','districtId: catalogId(branch.district.id), districtName: requiredText(branch.district.name),','...branchArea(branch),');
change('src/context/expertSearch.ts',"import { ApiError }","import { viewArea } from '../utils/catalogLocation';\nimport { ApiError }");
change('src/context/expertSearch.ts','districtId = catalogId(source.districtId, 400)','area = viewArea(source)');
change('src/context/expertSearch.ts','catalogId(service.districtId, 400) !== districtId','service.districtId !== area.districtId || (service.wardId ?? null) !== (area.wardId ?? null)');
change('src/context/expertSearch.ts','{ id, businessId, districtId, name:','{ id, businessId, ...area, name:');
change('src/context/expertSearch.ts','address: requiredText(source.address), districtName: requiredText(source.districtName)','address: requiredText(source.address)');
write('src/context/DistrictContext.tsx',`import React, { createContext, useContext, useMemo, useState } from 'react';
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
`);
change('src/context/CustomerProviders.tsx','selectedDistrict={district.selection}','selectedDistrict={district.selection} selectedWard={district.wardSelection} onSelectWard={district.selectWard}');
change('src/components/home/DistrictPickerModal.tsx',"import { useDistrictFeed }","import { useLocationFeed }");
change('src/components/home/DistrictPickerModal.tsx','AppButton, Notice, TextField','AppButton, Notice, Segmented, TextField');
change('src/components/home/DistrictPickerModal.tsx','  selectedDistrict: PublicDistrict | null;','  selectedDistrict: PublicDistrict | null;\n  selectedWard?: PublicDistrict | null;\n  onSelectWard?: (ward: PublicDistrict | null) => void;');
change('src/components/home/DistrictPickerModal.tsx','{ selectedDistrict, onSelect, onClose }','{ selectedDistrict, selectedWard, onSelectWard, onSelect, onClose }');
change('src/components/home/DistrictPickerModal.tsx',"  const [search, setSearch] = useState('');","  const [search, setSearch] = useState(''), [kind, setKind] = useState<'ward' | 'district'>(selectedDistrict || !onSelectWard ? 'district' : 'ward');");
change('src/components/home/DistrictPickerModal.tsx','useDistrictFeed({ search:','useLocationFeed(kind, { search:');
change('src/components/home/DistrictPickerModal.tsx','[feed.items]);','[feed.items, kind]);',2);
change('src/components/home/DistrictPickerModal.tsx','if (id === ALL_AREAS_VALUE) onSelect(null);','const choose = kind === \'ward\' ? onSelectWard : onSelect;\n    if (id === ALL_AREAS_VALUE) onSelect(null);');
change('src/components/home/DistrictPickerModal.tsx','if (district) onSelect(district);','if (district) choose?.(district);');
change('src/components/home/DistrictPickerModal.tsx','title="Chọn quận"','title={onSelectWard ? \'Chọn khu vực\' : \'Chọn quận\'}');
change('src/components/home/DistrictPickerModal.tsx','selectedValue={selectedDistrict?.id ?? ALL_AREAS_VALUE}','selectedValue={(kind === \'ward\' ? selectedWard : selectedDistrict)?.id ?? ALL_AREAS_VALUE}');
change('src/components/home/DistrictPickerModal.tsx',"'Tải thêm quận'","kind === 'ward' ? 'Tải thêm phường / xã' : onSelectWard ? 'Tải thêm quận / huyện' : 'Tải thêm quận'");
change('src/components/home/DistrictPickerModal.tsx','      <TextField label="Tìm quận"',`      {onSelectWard ? <Segmented value={kind} onChange={value => { setKind(value === 'ward' ? 'ward' : 'district'); setSearch(''); }} options={[{ key: 'ward', label: 'Phường / Xã' }, { key: 'district', label: 'Quận / Huyện' }]} /> : null}
      <TextField label={kind === 'ward' ? 'Tìm phường / xã' : 'Tìm quận'}`);
change('src/hooks/useCatalog.ts','useCatalog(districtId?: string)','useCatalog(districtId?: string, wardId?: string)');
change('src/hooks/useCatalog.ts','{ districtId }), limit:','{ districtId }), ...(wardId === undefined ? {} : { wardId }), limit:');
change('src/screens/HomeScreen.tsx','{ selectedDistrict, selectedDistrictId, openPicker }','{ selectedDistrict: legacyLabel, selectedLocationLabel, selectedDistrictId, selectedWardId, openPicker }');
change('src/screens/HomeScreen.tsx','const catalog = useCatalog(selectedDistrictId),','const selectedDistrict = selectedLocationLabel ?? legacyLabel;\n  const catalog = useCatalog(selectedDistrictId, selectedWardId),');
change('src/screens/HomeScreen.tsx',"subtitle={selectedDistrictId ?","subtitle={selectedDistrictId || selectedWardId ?");
change('src/screens/SearchScreen.tsx',"import { groupSearchRows }","import { areaLabel, branchArea } from '../utils/catalogLocation';\nimport { groupSearchRows }");
change('src/screens/SearchScreen.tsx','{ selectedDistrict, selectedDistrictId, openPicker, selectDistrict }','{ selectedDistrict: legacyLabel, selectedLocationLabel, selectedDistrictId, selectedWardId, openPicker, selectDistrict }');
change('src/screens/SearchScreen.tsx','  const location = selectedDistrictId;','  const selectedDistrict = selectedLocationLabel ?? legacyLabel, location = selectedDistrictId || selectedWardId;\n  const areaFilter = { ...(selectedDistrictId ? { districtId: selectedDistrictId } : {}), ...(selectedWardId ? { wardId: selectedWardId } : {}) };');
change('src/screens/SearchScreen.tsx','...(location ? { districtId: location } : {})','...areaFilter',2);
change('src/screens/SearchScreen.tsx','branch.district.id === location','branch.district?.id === selectedDistrictId');
change('src/screens/SearchScreen.tsx','!location || branch.district?.id === selectedDistrictId','(!selectedDistrictId || branch.district?.id === selectedDistrictId) && (!selectedWardId || branch.ward?.id === selectedWardId)');
change('src/screens/SearchScreen.tsx','businesses.error, location]','businesses.error, location, selectedDistrictId, selectedWardId]');
change('src/screens/SearchScreen.tsx','{item.districtName}','{areaLabel(item)}');
change('src/screens/SearchScreen.tsx','{item.branch.district.name}','{areaLabel(branchArea(item.branch))}');
change('src/screens/SearchScreen.tsx','  const [venueLoading, setVenueLoading]',`  const venueScope = JSON.stringify([query.trim(), selectedDistrictId, selectedWardId, businesses.items.map(item => item.id)]);
  const [venueProof, setVenueProof] = useState('');
  const [venueLoading, setVenueLoading]`);
change('src/screens/SearchScreen.tsx','if (active) setVenueBranches(groups.flat());','if (active) { setVenueBranches(groups.flat()); setVenueProof(venueScope); }');
change('src/screens/SearchScreen.tsx','businesses.error, location, selectedDistrictId, selectedWardId]','businesses.error, location, selectedDistrictId, selectedWardId, venueScope]');
change('src/screens/SearchScreen.tsx','data={venueBranches}','data={venueProof === venueScope && !businesses.isLoading && !businesses.error ? venueBranches : []}');

const changed=[];
function scan(base){for(const entry of fs.readdirSync(base,{withFileTypes:true})){const absolute=path.join(base,entry.name);if(entry.isDirectory())scan(absolute);else{const file=path.relative(stage,absolute).replaceAll('\\','/'),source=path.join(mobile,file),bytes=fs.readFileSync(absolute),before=fs.existsSync(source)?hash(fs.readFileSync(source)):null;if(hash(bytes)!==before){if(before){const backup=path.join(dir,'before',file);fs.mkdirSync(path.dirname(backup),{recursive:true});fs.copyFileSync(source,backup);}changed.push({file,before,after:hash(bytes)});}}}}
scan(path.join(stage,'src'));
const manifest={mobile,stage,indexHash:indexHash(),createdAt:new Date().toISOString(),files:changed};fs.writeFileSync(manifestPath,JSON.stringify(manifest,null,2));
console.log(JSON.stringify({stage,files:changed.map(row=>row.file),count:changed.length,indexUnchanged:true}));
