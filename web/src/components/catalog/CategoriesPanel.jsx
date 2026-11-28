import React, {useRef, useState} from 'react';
import {Plus, Pencil, Trash2} from 'lucide-react';
import {categoriesApi} from '../../api/apiClient';
import {useCatalogResource} from '../../hooks/useCatalogResource';
import {Button, Card, Dialog, EmptyState, ErrorState, Field, Input, Skeleton} from '../ui';
import MediaUpload from '../media/MediaUpload';
import PrivateMediaPreview from '../media/PrivateMediaPreview';

export function categoryPayload(form) {
  const name = form.name.trim(), slug = form.slug.trim();
  if (!name || name.length > 120) throw new Error('Tên danh mục từ 1 đến 120 ký tự.');
  if (slug.length > 120 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error('Mã danh mục tối đa 120 ký tự, dùng chữ thường không dấu, số và dấu gạch ngang giữa các từ.');
  if (form.coverMediaId != null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(form.coverMediaId)) throw new Error('Ảnh đại diện chưa hợp lệ. Vui lòng chọn lại ảnh.');
  return {name, slug, ...(Object.hasOwn(form, 'coverMediaId') ? {coverMediaId: form.coverMediaId ?? null} : {})};
}

export default function CategoriesPanel({businessId, disabled = false, onSelect, selectedId, onBusyChange}) {
  const [query, setQuery] = useState({page: 1, search: ''}), [search, setSearch] = useState('');
  const [draft, setDraft] = useState(null), [removing, setRemoving] = useState(null), [validation, setValidation] = useState('');
  const [uploadState, setUploadState] = useState(null), uploadPending = useRef(null), renderedDraft = useRef(null);
  const resource = useCatalogResource({businessId, disabled, resourceKey: JSON.stringify(query), read: () => categoriesApi.list(businessId, query)});
  const run = async (operation, message) => {if (!resource.canEdit()) return false;onBusyChange?.(true);try {return await resource.mutate(operation, message);} finally {onBusyChange?.(false);}};
  const activeDraft = draft?.key === resource.key ? draft : null, target = removing?.key === resource.key ? removing.item : null;
  renderedDraft.current = activeDraft?.token;
  const uploading = () => Boolean(activeDraft && uploadPending.current?.token === activeDraft.token && uploadPending.current.busy);
  const locked = disabled || resource.busy || !resource.ready || Boolean(activeDraft && uploadState?.token === activeDraft.token && uploadState.busy);
  const open = item => {if (resource.canEdit() && !uploading()) {resource.clearMutationError(); setValidation(''); setDraft({key: resource.key, token: {}, id: item?.id, name: item?.name ?? '', slug: item?.slug ?? '', coverMediaId: item?.coverMediaId ?? null, coverMediaBranchId: item?.coverMediaBranchId ?? null});}};
  const close = () => {if (resource.canEdit() && !uploading()) {renderedDraft.current = null; resource.clearMutationError(); setDraft(null); setRemoving(null); setValidation('');}};
  const save = async event => {
    event.preventDefault(); if (!activeDraft || !resource.canEdit() || uploading()) return;
    let body; try {body = categoryPayload(activeDraft); setValidation('');} catch (error) {setValidation(error.message); return;}
    if (await run(() => activeDraft.id ? categoriesApi.update(businessId, activeDraft.id, body) : categoriesApi.create(businessId, body), 'Đã lưu danh mục')) setDraft(null);
  };
  const remove = async () => {if (target && await run(() => categoriesApi.remove(businessId, target.id), 'Đã xóa danh mục')) setRemoving(null);};
  const applySearch = event => {
    event.preventDefault(); if (!resource.canEdit() || uploading()) return;
    if (search.trim().length > 120) {setValidation('Từ khóa tối đa 120 ký tự.'); return;}
    setValidation(''); setDraft(null); setRemoving(null);
    if (query.page === 1 && query.search === search.trim()) void resource.reload(); else setQuery({page: 1, search: search.trim()});
  };
  const change = field => event => {if (resource.canEdit()) setDraft(s => ({...s, [field]: event.target.value}));};
  return <Card className="bb-categories-panel p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold">Danh mục dịch vụ</h2><p className="mt-1 text-sm text-[var(--bb-muted)]">Dùng chung cho các chi nhánh của doanh nghiệp đang chọn.</p></div><Button disabled={locked} onClick={() => open(null)}><Plus size={16}/>Thêm danh mục</Button></div>
    {!resource.allowed ? <EmptyState title="Bạn không có quyền quản lý danh mục"/> : <div className="mt-4 space-y-4">
      <form onSubmit={applySearch} className="flex flex-wrap items-center gap-3"><Field label="Tìm danh mục" className="min-w-56 flex-1"><Input maxLength={120} disabled={locked} value={search} onChange={event => {if (resource.canEdit()) setSearch(event.target.value);}} placeholder="Tên hoặc mã danh mục"/></Field><Button type="submit" variant="secondary" disabled={locked}>Tìm danh mục</Button></form>
      {!activeDraft && validation && <p role="alert" className="text-sm text-[var(--bb-danger)]">{validation}</p>}
      {resource.error ? <ErrorState message={resource.error} onRetry={resource.reload}/> : resource.loading ? <Skeleton rows={3}/> : <>
        <p className="text-xs text-[var(--bb-muted)]">Tổng {resource.value.total} danh mục · Trang {query.page}</p>
        {!resource.value.items.length ? <EmptyState title="Chưa có danh mục phù hợp" description="Thêm danh mục hoặc thay đổi từ khóa tìm kiếm."/> : <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-left text-sm"><thead className="bg-[var(--bb-surface-subtle)] text-xs uppercase tracking-wide text-[var(--bb-muted)]"><tr><th className="px-4 py-3">Danh mục</th><th className="px-4 py-3">Mã</th><th className="px-4 py-3">Hành động</th></tr></thead><tbody className="divide-y divide-[var(--bb-border)]">{resource.value.items.map(item => <tr key={item.id}><td className="px-4 py-4 font-semibold">{item.name}</td><td className="px-4 py-4">{item.slug}</td><td className="px-4 py-4"><div className="flex flex-wrap gap-2">{onSelect && <Button size="sm" variant={selectedId === item.id ? 'primary' : 'secondary'} disabled={locked} onClick={() => {if (resource.canEdit()) onSelect(item);}}>{selectedId === item.id ? 'Đang chọn' : 'Chọn danh mục'}</Button>}<Button size="sm" variant="secondary" disabled={locked} onClick={() => open(item)}><Pencil size={14}/>Sửa danh mục</Button><Button size="sm" variant="ghost" disabled={locked} onClick={() => {if (resource.canEdit()) setRemoving({key: resource.key, item});}}><Trash2 size={14}/>Xóa danh mục</Button></div></td></tr>)}</tbody></table></div>}
        <div className="flex justify-end gap-2"><Button variant="secondary" disabled={locked || query.page <= 1} onClick={() => {if (resource.canEdit()) setQuery(s => ({...s, page: s.page - 1}));}}>Trang danh mục trước</Button><Button variant="secondary" disabled={locked || query.page * resource.value.limit >= resource.value.total} onClick={() => {if (resource.canEdit() && query.page * resource.value.limit < resource.value.total) setQuery(s => ({...s, page: s.page + 1}));}}>Trang danh mục sau</Button></div>
      </>}
    </div>}
    <Dialog open={Boolean(activeDraft) && resource.ready} onClose={close} title={activeDraft?.id ? 'Chỉnh sửa danh mục' : 'Thêm danh mục'} footer={<><Button variant="secondary" disabled={locked} onClick={close}>Hủy</Button><Button type="submit" form="catalog-category-form" disabled={locked} loading={resource.busy}>Lưu danh mục</Button></>}>
      {activeDraft && <form id="catalog-category-form" onSubmit={save} className="grid gap-4 sm:grid-cols-2"><Field label="Tên danh mục" required><Input required maxLength={120} disabled={locked} value={activeDraft.name} onChange={change('name')}/></Field><Field label="Mã danh mục" required hint="Ví dụ: cham-soc-toc"><Input required maxLength={120} disabled={locked} value={activeDraft.slug} onChange={change('slug')}/></Field>
        <section className="space-y-3 sm:col-span-2" aria-label="Ảnh đại diện danh mục"><h3 className="font-semibold">Ảnh đại diện danh mục</h3><p className="text-sm text-[var(--bb-muted)]">Chọn ảnh đúng nội dung dịch vụ. Ảnh sẽ hiển thị trên danh mục công khai sau khi lưu.</p>
          {activeDraft.coverMediaId ? <><PrivateMediaPreview businessId={businessId} branchId={activeDraft.coverMediaBranchId} mediaId={activeDraft.coverMediaId} purpose="PROMOTIONAL" label={'Ảnh đại diện '+activeDraft.name} disabled={locked}/><Button variant="ghost" disabled={locked} onClick={()=>{if(resource.canEdit()&&!uploading())setDraft(s=>({...s,coverMediaId:null,coverMediaBranchId:null}));}}>Gỡ ảnh đại diện</Button></> : <p className="text-sm text-[var(--bb-muted)]">Chưa có ảnh đại diện.</p>}
          <MediaUpload key={activeDraft.key+':'+(activeDraft.id??'new')} businessId={businessId} purpose="PROMOTIONAL" targetKey={activeDraft.key+':'+(activeDraft.id??'new')} label={activeDraft.coverMediaId?'Thay ảnh đại diện':'Tải ảnh đại diện'} disabled={disabled||resource.busy||!resource.ready} onBusyChange={busy=>{if(renderedDraft.current===activeDraft.token){uploadPending.current={token:activeDraft.token,busy};setUploadState({token:activeDraft.token,busy});onBusyChange?.(busy);}}} onUploaded={media=>{if(!resource.canEdit()||renderedDraft.current!==activeDraft.token)throw new Error('Danh mục đã thay đổi. Vui lòng mở lại.');setDraft(s=>s?.token===activeDraft.token?{...s,coverMediaId:media.id,coverMediaBranchId:null}:s);}}/>
        </section>
        {validation && <p role="alert" className="text-sm text-[var(--bb-danger)] sm:col-span-2">{validation}</p>}{resource.mutationError && <p role="alert" className="text-sm text-[var(--bb-danger)] sm:col-span-2">{resource.mutationError}</p>}</form>}
    </Dialog>
    <Dialog open={Boolean(target) && resource.ready} onClose={close} title="Xóa danh mục?" description={resource.ready ? target?.name : ''} footer={<><Button variant="secondary" disabled={locked} onClick={close}>Giữ lại</Button><Button variant="danger" disabled={locked} loading={resource.busy} onClick={remove}>Xác nhận xóa danh mục</Button></>}><p className="text-sm leading-6 text-[var(--bb-muted)]">Chỉ xóa được khi không còn dịch vụ đang sử dụng danh mục. Lịch sử được giữ nguyên.</p>{resource.mutationError && <p role="alert" className="mt-3 text-sm text-[var(--bb-danger)]">{resource.mutationError}</p>}</Dialog>
  </Card>;
}
