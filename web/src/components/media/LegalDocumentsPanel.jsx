import '../../styles/business-profile-details.css';
import {visibleReviewNote} from '../../utils/reviewPresentation';
import React, {lazy, Suspense, useEffect, useRef, useState} from 'react';
import {FileCheck2} from 'lucide-react';
import toast from 'react-hot-toast';
import {branchesApi, businessApi, documentsApi, mediaApi} from '../../api/apiClient';
import {useAuthStore} from '../../store/authStore';
import {captureSessionGeneration, isSessionGenerationCurrent} from '../../utils/sessionGeneration';
import {downloadPrivatePdf} from '../../utils/downloadPrivatePdf';
import {Badge, Button, Card, Dialog, EmptyState, ErrorState, Field, Select, Skeleton} from '../ui';
import LegalFileUpload from './LegalFileUpload';

const PdfPreview = lazy(() => import('../admin/PdfPreview'));

const types = {
  BUSINESS_LICENSE: 'Giấy phép kinh doanh',
  BRANCH_REGISTRATION: 'Giấy tờ xác minh chi nhánh',
  OWNER_ID_CARD: 'Giấy tờ định danh người đại diện',
  TAX_DOCUMENT: 'Tài liệu thuế',
  OTHER: 'Tài liệu khác',
};
const editable = status => ['DRAFT', 'REJECTED'].includes(status);
const emptyMode = kind => ({type: kind === 'BRANCH' ? 'BRANCH_REGISTRATION' : 'BUSINESS_LICENSE', document: null, nonce: 0});

// Parent pages key the panel to their selected record. This component also
// fences its own first render and every async result independently.
export default function LegalDocumentsPanel({kind, businessId, branchId = null, disabled = false, canStart = () => true, onBusyChange, onChanged, onReview, onBeforeSubmit, embedded = false, compact = false, hideSubmit = false}) {
  const userId = useAuthStore(s => s.user?.id), sessionId = useAuthStore(s => s.user?.sessionId);
  const revision = useAuthStore(s => s.contextRevision ?? 0), can = useAuthStore(s => s.can);
  const id = kind === 'BUSINESS' ? businessId : branchId;
  const permission = kind === 'BUSINESS' ? 'business.manage' : 'branch.manage';
  const allowed = ['BUSINESS', 'BRANCH'].includes(kind) && Boolean(businessId && id) && can(permission) && can('media.manage');
  const key = JSON.stringify([userId, sessionId, revision, kind, businessId, branchId, allowed]);
  const [snapshot, setSnapshot] = useState({key: null, loading: true, error: '', target: null, items: [], total: 0, page: 1});
  const [mode, setMode] = useState(() => emptyMode(kind)), [busy, setBusy] = useState(false), [uploading, setUploading] = useState(false), [conflict, setConflict] = useState(false), [preview, setPreview] = useState(null);
  const life = useRef({active: false, busy: false, uploading: false, sequence: 0});
  const rendered=useRef(key),blocked=useRef(disabled);rendered.current=key;blocked.current=disabled;
  const current = (owner, lease) => {
    const s = useAuthStore.getState();
    return life.current === owner && owner.active && owner.key === key && rendered.current === key && (s.contextRevision ?? 0) === revision &&
      isSessionGenerationCurrent(lease) && s.user?.id === userId && s.user?.sessionId === sessionId &&
      s.activeContext().tenantId === businessId && s.can(permission) && s.can('media.manage');
  };
  const report = owner => {if(!current(owner,captureSessionGeneration()))return;const value=owner.busy||owner.uploading;if(owner.reported!==value){owner.reported=value;onBusyChange?.(value);}};
  const load = async (page = 1) => {
    const owner = life.current, lease = captureSessionGeneration();
    if (!allowed || owner.busy || owner.uploading || !current(owner, lease)) return;
    const sequence = ++owner.sequence;
    setSnapshot(s => ({...s, key, loading: true, error: '', page}));
    try {
      const [target, list] = await Promise.all([
        kind === 'BUSINESS' ? businessApi.getById(id) : branchesApi.getById(id),
        documentsApi.list(kind, id, page),
      ]);
      if (!current(owner, lease) || sequence !== owner.sequence) return;
      if (target.id !== id || kind === 'BRANCH' && target.businessId !== businessId) throw new Error('Hồ sơ không thuộc cơ sở đang chọn.');
      if (list.targetKind!==kind||list.targetId!==id||list.businessId!==businessId||list.branchId!==(kind==='BRANCH'?branchId:null)) throw new Error('Tài liệu trả về không đúng phạm vi hồ sơ đang chọn.');
      setSnapshot({key, loading: false, error: '', target, ...list});
      if(compact&&editable(target.status)&&list.items.length===1){const document=list.items[0];setMode(currentMode=>({type:document.documentType,document,nonce:currentMode.nonce+1}));}
    } catch (error) {
      if (current(owner, lease) && sequence === owner.sequence) setSnapshot(s => ({...s, key, loading: false, error: error.message}));
    }
  };
  useEffect(() => {
    const owner = {active: true, key, busy: false, uploading: false, sequence: 0};
    life.current = owner;
    setMode(emptyMode(kind)); setBusy(false); setUploading(false); setConflict(false); setPreview(null);
    void load();
    return () => {owner.active = false;if(owner.reported){owner.reported=false;onBusyChange?.(false);}};
  }, [key]);
  const callbackOwner=life.current;
  const ready = snapshot.key === key && !snapshot.loading && !snapshot.error;
  const writable = ready && editable(snapshot.target?.status);
  const locked = disabled || busy || uploading || !writable || conflict;
  const selectMode = document => {
    if (locked || !canStart() || life.current.busy || life.current.uploading || !current(life.current,captureSessionGeneration())) return;
    setMode(m => ({type: document?.documentType ?? (kind === 'BRANCH' ? 'BRANCH_REGISTRATION' : 'BUSINESS_LICENSE'), document, nonce: m.nonce + 1}));
  };
  const uploaded = async media => {
    const owner = life.current, lease = captureSessionGeneration();
    if (owner!==callbackOwner || blocked.current || !canStart() || conflict || !writable || owner.busy || !current(owner, lease)) throw new Error('Hồ sơ đã thay đổi. Hãy tải lại trước khi lưu tài liệu.');
    owner.busy = true; setBusy(true);report(owner);
    try {
      const record = mode.document
        ? await documentsApi.replace(kind, id, mode.document.id, {mediaId: media.id, expectedUpdatedAt: mode.document.updatedAt})
        : await documentsApi.attach(kind, id, {mediaId: media.id, documentType: mode.type});
      if (!current(owner, lease)) return;
      // Use the committed record immediately. Refresh failures must never turn
      // an already successful attachment into another POST attempt.
      setSnapshot(s => {
        const found = s.items.some(item => item.id === record.id);
        const items = found ? s.items.map(item => item.id === record.id ? record : item)
          : s.page === 1 ? [record, ...s.items].slice(0, 20) : s.items;
        return {...s, items, total: s.total + (found || mode.document ? 0 : 1)};
      });
      if (mode.document) setMode(m => ({...m, document: record}));
      return record;
    } catch (error) {
      if (current(owner, lease) && error.status === 409) setConflict(true);
      throw error;
    } finally {
      owner.busy = false;
      if (current(owner, lease)){setBusy(false);report(owner);}
    }
  };
  const download = async document => {
    const owner = life.current, lease = captureSessionGeneration();
    if (owner!==callbackOwner || blocked.current || !canStart() || owner.busy || owner.uploading || !ready || !current(owner, lease)) return;
    owner.busy = true; setBusy(true);report(owner);
    try {
      await downloadPrivatePdf(() => mediaApi.privateContent(document.mediaId), () => current(owner, lease), `${document.documentType}.pdf`);
    } catch (error) {if (current(owner, lease)) toast.error(error.message);}
    finally {owner.busy = false; if (current(owner, lease)){setBusy(false);report(owner);}}
  };
  const view = async document => {
    const owner = life.current, lease = captureSessionGeneration();
    if (owner!==callbackOwner || blocked.current || !canStart() || owner.busy || owner.uploading || !ready || !current(owner, lease)) return;
    owner.busy = true; setBusy(true);report(owner);
    try {
      const blob = await mediaApi.privateContent(document.mediaId);
      if (!current(owner, lease)) return;
      if (blob.type !== 'application/pdf') throw new Error('Tệp tải về không phải PDF hợp lệ.');
      setPreview({document,blob});
    } catch (error) {if (current(owner, lease)) toast.error(error.message);}
    finally {owner.busy = false; if (current(owner, lease)){setBusy(false);report(owner);}}
  };
  const submit = async () => {
    const owner = life.current, lease = captureSessionGeneration();
    if (owner!==callbackOwner || locked || blocked.current || !canStart() || owner.busy || owner.uploading || !snapshot.total || !current(owner, lease)) return;
    owner.busy = true; setBusy(true);report(owner);
    try {
      if (onBeforeSubmit && !await onBeforeSubmit()) return;
      if (!current(owner, lease)) return;
      const record = await documentsApi.submit(kind, id, {});
      if (!current(owner, lease)) return;
      setSnapshot(s => ({...s, target: record}));
      toast.success('Đã gửi hồ sơ chờ duyệt');
      onChanged?.(record);
    } catch (error) {
      if (current(owner, lease)) {toast.error(error.message); if (error.status === 409) setConflict(true);}
    } finally {owner.busy = false; if (current(owner, lease)){setBusy(false);report(owner);}}
  };
  const reload = () => {
    if (life.current.busy || life.current.uploading || disabled) return;
    setConflict(false); setPreview(null); setMode(m => ({...emptyMode(kind), nonce: m.nonce + 1})); void load(snapshot.page);
  };
  if (!allowed) return embedded?<EmptyState title="Lưu hồ sơ trước khi bổ sung tài liệu"/>:<Card><EmptyState title="Lưu hồ sơ trước khi bổ sung tài liệu"/></Card>;
  if (snapshot.key !== key || snapshot.loading) return embedded?<Skeleton rows={2}/>:<Card className="p-5"><Skeleton rows={4}/></Card>;
  if (snapshot.error) return embedded?<ErrorState message={snapshot.error} onRetry={reload}/>:<Card><ErrorState message={snapshot.error} onRetry={reload}/></Card>;
  const Container=embedded?'div':Card;
  return <Container className={embedded?'min-w-0':compact?'p-4 sm:p-5':'p-5'}>
    {!embedded&&<div className="flex flex-wrap items-center justify-between gap-3 gm-profile-legal-heading"><div><h2 className="font-bold">Hồ sơ pháp lý</h2><p className="mt-1 text-sm text-[var(--bb-muted)]">Giấy tờ được bảo vệ theo quyền truy cập.</p></div><Badge>{snapshot.target.status}</Badge></div>}
    {visibleReviewNote(snapshot.target.reviewNote) && <p role="status" className="gm-profile-review-note">{visibleReviewNote(snapshot.target.reviewNote)}</p>}
    <div className={embedded?'space-y-4':compact?'mt-3 space-y-3':'mt-4 space-y-4'}>
      {!snapshot.items.length ? compact?null:<EmptyState icon={FileCheck2} title="Chưa có tài liệu" description="Bổ sung PDF riêng tư trước khi gửi duyệt."/> : snapshot.items.map(document => <article key={document.id} className={compact?'flex flex-col gap-3 rounded-xl border border-[var(--bb-border)] p-3 sm:flex-row sm:items-center sm:justify-between':'grid gap-3 rounded-xl border border-[var(--bb-border)] p-4 sm:grid-cols-2'}>
        <div><div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{types[document.documentType] || document.documentType}</p><Badge>{document.status}</Badge></div>{visibleReviewNote(document.reviewNote) && <p className="mt-2 text-sm text-[var(--bb-muted)]">{visibleReviewNote(document.reviewNote)}</p>}</div>
        <div className="flex flex-wrap items-start gap-2 sm:justify-end"><Button variant="secondary" disabled={disabled || busy || uploading} onClick={() => view(document)}>Xem PDF</Button><Button variant="secondary" disabled={disabled || busy || uploading} onClick={() => download(document)}>Tải PDF</Button>{writable&&!compact&&<Button variant="secondary" disabled={locked} onClick={() => selectMode(document)}>Thay tệp</Button>}</div>
      </article>)}
      {(!compact||snapshot.total>20)&&<div className="flex flex-wrap items-center justify-end gap-3"><span className="text-xs text-[var(--bb-muted)]">Tổng {snapshot.total} tài liệu · Trang {snapshot.page}</span><Button variant="secondary" disabled={disabled || busy || uploading || snapshot.page <= 1} onClick={() => load(snapshot.page - 1)}>Trang trước</Button><Button variant="secondary" disabled={disabled || busy || uploading || snapshot.page * 20 >= snapshot.total} onClick={() => load(snapshot.page + 1)}>Trang sau</Button></div>}
      {conflict && <div role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">Hồ sơ đã thay đổi hoặc tài liệu đã tồn tại. Tải lại và chọn tài liệu hiện tại trước khi thay tệp.<Button variant="secondary" className="mt-3" disabled={disabled || busy || uploading} onClick={reload}>Tải lại hồ sơ</Button></div>}
      {writable && (!compact||!snapshot.total||mode.document) && <article className={compact?'space-y-3':'grid gap-3 rounded-xl border border-[var(--bb-border)] p-4 sm:grid-cols-2'}>
        {!compact&&<Field label="Loại tài liệu" required><Select value={mode.type} disabled={locked || Boolean(mode.document)} onChange={event => {if (!locked && !life.current.busy && !life.current.uploading && types[event.target.value]) setMode(m => ({...m, type: event.target.value, nonce: m.nonce + 1}));}}>{Object.entries(types).filter(([value])=>kind !== 'BRANCH' || value === 'BRANCH_REGISTRATION' || value === mode.type).map(([value, label]) => <option key={value} value={value}>{label}</option>)}{mode.document && !types[mode.type] && <option value={mode.type}>{mode.type}</option>}</Select></Field>}
        {mode.document && !compact && <div className="flex items-end"><Button variant="secondary" disabled={locked} onClick={() => selectMode(null)}>Thêm loại tài liệu khác</Button></div>}
        <div className="sm:col-span-2"><LegalFileUpload key={`${key}:${mode.nonce}`} businessId={businessId} branchId={kind === 'BRANCH' ? branchId : null} targetKey={`${id}:${mode.type}:${mode.document?.id ?? ''}:${mode.nonce}`} disabled={disabled || busy || conflict} compact={compact} label={kind==='BRANCH'?(mode.document?'Thay giấy tờ xác minh chi nhánh':'Giấy tờ xác minh chi nhánh'):(mode.document?'Thay giấy chứng nhận đăng ký kinh doanh':'Giấy chứng nhận đăng ký kinh doanh')} onUploaded={uploaded} onBusyChange={value => {const owner = life.current;if (owner===callbackOwner && current(owner,captureSessionGeneration()) && (!value || !blocked.current&&canStart())) {owner.uploading = value; setUploading(value);report(owner);}}}/></div>
      </article>}
      {!writable && <p className="text-sm text-[var(--bb-muted)]">{compact?'Tài liệu đã được khóa sau khi hồ sơ được duyệt.':'Trạng thái hiện tại không cho phép thay tài liệu. Bạn có thể tải hồ sơ để xem.'}</p>}
      {(!compact||!hideSubmit&&writable)&&<div className="flex flex-wrap items-center justify-end gap-3">{!compact&&<Button variant="secondary" disabled={disabled || busy || uploading} onClick={reload}>Tải lại hồ sơ</Button>}{!hideSubmit&&writable && kind === 'BUSINESS' && <Button loading={busy} disabled={locked || !snapshot.total} onClick={submit}>Gửi duyệt hồ sơ</Button>}{!hideSubmit&&writable && kind === 'BRANCH' && <Button disabled={locked || !snapshot.total} onClick={() => onReview?.(snapshot.target)}>Gửi duyệt</Button>}</div>}
    </div>
    <Dialog open={Boolean(preview)} onClose={()=>{if(!busy)setPreview(null);}} title={preview?types[preview.document.documentType]||preview.document.documentType:'Xem tài liệu'} description="Tài liệu PDF bạn đã tải lên." size="xl">{preview&&<Suspense fallback={<p role="status">Đang mở trình đọc PDF…</p>}><PdfPreview blob={preview.blob}/></Suspense>}</Dialog>
  </Container>;
}
