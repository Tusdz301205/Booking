import AddressSelector,{addressPayload} from '../../components/address/AddressSelector';
import React,{useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {ArrowRight,Building2,CheckCircle2,FileCheck2,FileUp,Hash,ImagePlus,MapPin,Pencil,Plus,Send,Trash2} from 'lucide-react';
import toast from 'react-hot-toast';
import LegalDocumentsPanel from '../../components/media/LegalDocumentsPanel';
import {validateLegalFile} from '../../components/media/LegalFileUpload';
import {authApi,businessApi,documentsApi,mediaApi} from '../../api/apiClient.js';
import {useAuthStore} from '../../store/authStore.js';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../../utils/sessionGeneration.js';
import {Badge,Button,Card,Dialog,ErrorState,Field,Input,Page,PageHeader,Skeleton,Textarea} from '../../components/ui';
import {BRAND} from '../../config/brand';

const empty={provinceCode:'',provinceName:'',wardCode:'',wardName:'',addressDetail:'',name:'',serviceFocus:'',legalEntityType:'',legalName:'',registrationNumber:'',registeredAddress:'',description:'',contactEmail:'',contactPhone:''};
const fields=record=>Object.fromEntries(Object.keys(empty).map(key=>[key,record?.[key]||'']));
const editable=status=>!status||['DRAFT','REJECTED'].includes(status);
const imageTypes=['image/jpeg','image/png','image/webp'];
const StepTitle=({number,children,aside})=><div className="flex items-center justify-between gap-3"><h3 className="flex items-center gap-2 text-sm font-bold"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[var(--bb-ink)] text-[11px] text-white">{number}</span>{children}</h3>{aside}</div>;

function BusinessDraftEditor({draftId,onDone}){
  const userId=useAuthStore(s=>s.user?.id),sessionId=useAuthStore(s=>s.user?.sessionId),businessId=draftId==='new'?null:draftId,can=useAuthStore(s=>s.can);
  const [form,setForm]=useState(empty),[snapshot,setSnapshot]=useState({loading:true,error:'',business:null,businessId:null}),[saving,setSaving]=useState(false),[logoBusy,setLogoBusy]=useState(false),[logoPreview,setLogoPreview]=useState(''),[logoOpen,setLogoOpen]=useState(false),[pendingLogo,setPendingLogo]=useState(null),[pendingLegalFile,setPendingLegalFile]=useState(null),life=useRef({active:false,busy:false,logoBusy:false}),logoInput=useRef(null),legalInput=useRef(null);
  const current=(lease,owner)=>{const state=useAuthStore.getState();return life.current===owner&&owner.active&&isSessionGenerationCurrent(lease)&&state.user?.id===userId&&state.user?.sessionId===sessionId&&(!businessId||state.activeContext().tenantId===businessId);};
  const load=async()=>{
    const lease=captureSessionGeneration(),owner=life.current;if(!current(lease,owner)||!can('owner.onboard'))return;setSnapshot({loading:true,error:'',business:null,businessId});
    if(!businessId){setForm(empty);setSnapshot({loading:false,error:'',business:null,businessId:null});return;}
    try{const business=await businessApi.getById(businessId);if(!current(lease,owner))return;setForm(fields(business));setSnapshot({loading:false,error:'',business,businessId});}
    catch(error){if(current(lease,owner))setSnapshot({loading:false,error:error.message,business:null,businessId});}
  };
  useEffect(()=>{const owner={active:true,busy:false,logoBusy:false};life.current=owner;setSaving(false);setLogoBusy(false);setLogoOpen(false);setPendingLegalFile(null);setForm(empty);void load();return()=>{owner.active=false;};},[userId,sessionId,businessId]);
  useEffect(()=>{
    let active=true,url='';
    setLogoPreview('');
    if(pendingLogo){
      url=URL.createObjectURL(pendingLogo);
      setLogoPreview(url);
    }else if(snapshot.business?.id&&snapshot.business.logoMediaId&&snapshot.businessId===businessId){
      mediaApi.privateContent(snapshot.business.logoMediaId).then(blob=>{if(!active)return;url=URL.createObjectURL(blob);setLogoPreview(url);}).catch(()=>{if(active)setLogoPreview('');});
    }
    return()=>{active=false;if(url)URL.revokeObjectURL(url);};
  },[pendingLogo,snapshot.business?.id,snapshot.business?.logoMediaId,snapshot.businessId,businessId]);
  const persist=async({quiet=false}={})=>{
    const owner=life.current,lease=captureSessionGeneration();if(owner.busy||owner.logoBusy||!current(lease,owner)||!can('owner.onboard'))return false;owner.busy=true;setSaving(true);
    const legal=editable(snapshot.business?.status);
    const body={name:form.name.trim(),serviceFocus:form.serviceFocus.trim()||null,description:form.description.trim(),contactEmail:form.contactEmail.trim()||null,contactPhone:form.contactPhone.trim()||null,...(legal?{legalEntityType:form.legalEntityType||null,legalName:form.legalName.trim()||null,registrationNumber:form.registrationNumber.trim()||null,registeredAddress:form.registeredAddress.trim()||null,...addressPayload(form)}:{})};
    try{
      let record=snapshot.business?await businessApi.update(snapshot.business.id,body):await businessApi.create(body);
      if(!current(lease,owner))return;
      if(!businessId){
        setForm(fields(record));setSnapshot({loading:false,error:'',business:record,businessId});await authApi.reloadContext();if(!current(lease,owner))return;useAuthStore.getState().selectBusiness(record.id);
        if(pendingLogo){const media=await mediaApi.upload(pendingLogo,{purpose:'PROMOTIONAL',businessId:record.id});record=await businessApi.setLogo(record.id,media.id);setPendingLogo(null);}
        if(pendingLegalFile){
          const media=await mediaApi.uploadLegal(pendingLegalFile,{businessId:record.id,branchId:null});
          if(!current(lease,owner))return;
          if(!media?.id||media.purpose!=='LEGAL_DOCUMENT'||media.visibility!=='PRIVATE'||media.mimeType!=='application/pdf'||media.businessId!==record.id||media.branchId)throw new Error('Tệp xác minh chưa được lưu đúng phạm vi doanh nghiệp.');
          await documentsApi.attach('BUSINESS',record.id,{mediaId:media.id,documentType:'BUSINESS_LICENSE'});
          if(!current(lease,owner))return;
          setPendingLegalFile(null);
        }
      }
      setForm(fields(record));setSnapshot({loading:false,error:'',business:record,businessId});
      if(!quiet)toast.success('Đã lưu bản nháp doanh nghiệp');
      return true;
    }catch(error){if(current(lease,owner))toast.error(error.message);return false;}
    finally{owner.busy=false;if(current(lease,owner))setSaving(false);}
  };
  const save=async event=>{event.preventDefault();if(await persist())onDone();};
  const uploadLogoFile=async file=>{
    const owner=life.current,lease=captureSessionGeneration(),business=snapshot.business;
    if(owner.busy||owner.logoBusy)return;
    if(!business?.id){toast.error('Hãy lưu bản nháp doanh nghiệp trước khi tải logo.');return;}
    if(business.id!==businessId||!current(lease,owner)){toast.error('Doanh nghiệp đang chọn đã thay đổi. Vui lòng thử lại.');return;}
    owner.logoBusy=true;setLogoBusy(true);
    try{
      const media=await mediaApi.upload(file,{purpose:'PROMOTIONAL',businessId:business.id});
      if(!current(lease,owner)||useAuthStore.getState().activeContext().tenantId!==business.id)return;
      if(media.businessId!==business.id||media.branchId||media.purpose!=='PROMOTIONAL')throw new Error('Logo tải lên không thuộc doanh nghiệp này.');
      const record=await businessApi.setLogo(business.id,media.id);
      if(!current(lease,owner))return;
      setPendingLogo(null);setSnapshot(s=>({...s,business:record}));toast.success('Đã lưu logo thương hiệu');
    }catch(error){if(current(lease,owner))toast.error(error.message);}
    finally{owner.logoBusy=false;if(current(lease,owner))setLogoBusy(false);}
  };
  const chooseLogo=event=>{
    const file=event.target.files?.[0];event.target.value='';if(!file)return;
    if(!imageTypes.includes(file.type)||!file.size||file.size>8*1024*1024){toast.error('Logo phải là PNG, JPEG hoặc WebP, tối đa 8 MB.');return;}
    setPendingLogo(file);
    if(!snapshot.business?.id)toast.success('Đã chọn logo. Logo sẽ được tải lên sau khi lưu bản nháp.');
  };
  const chooseLegalFile=event=>{
    const file=event.target.files?.[0]||null;event.target.value='';if(!file)return;
    const error=validateLegalFile(file);if(error){toast.error(error);return;}
    setPendingLegalFile(file);toast.success('Đã chọn hồ sơ. Tệp sẽ được tải lên khi lưu bản nháp.');
  };
  useEffect(()=>{if(pendingLogo&&snapshot.business?.id===businessId&&!life.current.busy&&!life.current.logoBusy)void uploadLogoFile(pendingLogo);},[pendingLogo,snapshot.business?.id,businessId]);
  const update=key=>event=>{if(!life.current.busy&&!life.current.logoBusy)setForm(value=>({...value,[key]:event.target.value}));};
  const loading=snapshot.loading||snapshot.businessId!==businessId,business=snapshot.business,locked=saving||logoBusy,legalEditable=editable(business?.status);
  return <Page className="max-w-5xl">
    <PageHeader eyebrow={BRAND.business} title={business?'Chỉnh sửa bản nháp':'Đăng ký doanh nghiệp'} description="Điền thông tin và lưu bản nháp. Việc gửi xét duyệt được thực hiện tại danh sách hồ sơ." actions={<Button variant="secondary" disabled={locked} onClick={onDone}>Quay lại danh sách</Button>}/>
    {!can('owner.onboard')?<ErrorState title="Bạn không có quyền đăng ký doanh nghiệp"/>:loading?<Card className="p-6"><Skeleton rows={5}/></Card>:snapshot.error?<Card><ErrorState message={snapshot.error} onRetry={load}/></Card>:<>
      <Card className="overflow-hidden">
        <form onSubmit={save}>
          <section className="space-y-3 p-5"><StepTitle number="1" aside={business&&<Badge>{business.status}</Badge>}>Thông tin thương hiệu</StepTitle>
            <Field className="[&>span:last-child]:hidden" label="Tên thương hiệu" required><Input disabled={locked} required minLength={2} maxLength={120} placeholder="Ví dụ: ABC Beauty Salon" value={form.name} onChange={update('name')}/></Field>
            <Field className="[&>span:last-child]:hidden" label="Loại hình dịch vụ"><Input disabled={locked} maxLength={120} placeholder="Salon tóc, Nail, Spa..." value={form.serviceFocus} onChange={update('serviceFocus')}/></Field>
            <div>
              <p className="mb-2 text-sm font-semibold">Logo thương hiệu</p>
              <input ref={logoInput} type="file" accept="image/png,image/jpeg,image/webp" disabled={locked} onChange={chooseLogo} className="bb-sr-only"/>
              {logoPreview?<div className="flex flex-col gap-3 rounded-xl border border-[var(--bb-border)] bg-[var(--bb-surface-subtle)] p-3 sm:flex-row sm:items-center">
                <button type="button" disabled={locked} onClick={()=>setLogoOpen(true)} className="group mx-auto grid h-20 w-20 shrink-0 cursor-zoom-in place-items-center overflow-hidden rounded-xl border border-[var(--bb-border)] bg-white disabled:cursor-not-allowed sm:mx-0"><img src={logoPreview} alt="Logo thương hiệu hiện tại" className="h-full w-full object-contain transition group-hover:scale-105"/></button>
                <div className="min-w-0 flex-1 text-center sm:text-left"><p className="truncate text-sm font-semibold">{pendingLogo?pendingLogo.name:'Logo thương hiệu đã tải'}</p><p className="mt-1 text-xs text-[var(--bb-muted)]">Bấm vào ảnh để xem kích thước lớn.</p><p className="mt-0.5 text-xs text-[var(--bb-muted)]">PNG, JPEG hoặc WebP · Tối đa 8 MB</p></div>
                <div className="flex flex-wrap justify-center gap-2 sm:justify-end"><Button variant="secondary" disabled={locked} onClick={()=>setLogoOpen(true)}>Xem logo</Button><Button variant="secondary" disabled={locked} onClick={()=>logoInput.current?.click()}>Đổi ảnh</Button>{pendingLogo&&business&&<Button variant="secondary" disabled={locked} onClick={()=>void uploadLogoFile(pendingLogo)}>Thử tải lại</Button>}</div>
              </div>:<button type="button" disabled={locked} onClick={()=>logoInput.current?.click()} className="flex min-h-24 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--bb-border)] bg-[var(--bb-surface-subtle)] p-4 text-center transition hover:border-[var(--bb-brand)] hover:bg-[var(--bb-brand-soft)] disabled:cursor-not-allowed disabled:opacity-50"><ImagePlus size={20} className="text-[var(--bb-brand-strong)]"/><span className="text-sm font-semibold">Upload ảnh logo</span><span className="text-xs font-normal text-[var(--bb-muted)]">PNG, JPEG hoặc WebP · Tối đa 8 MB</span></button>}
              {pendingLogo&&!business&&<p className="mt-2 text-xs text-[var(--bb-muted)]">Logo sẽ được tải lên sau khi lưu hồ sơ.</p>}
            </div>
          </section>
          <section className="space-y-3 border-t border-[var(--bb-border)] p-5"><StepTitle number="2">Thông tin pháp lý</StepTitle>
            <fieldset disabled={locked||!legalEditable} className="space-y-3"><legend className="mb-2 text-sm font-semibold">Loại hình đăng ký</legend><label className="flex items-center gap-2 text-sm"><input type="radio" name="legalEntityType" value="ENTERPRISE" checked={form.legalEntityType==='ENTERPRISE'} onChange={update('legalEntityType')}/>Doanh nghiệp</label><label className="flex items-center gap-2 text-sm"><input type="radio" name="legalEntityType" value="HOUSEHOLD_BUSINESS" checked={form.legalEntityType==='HOUSEHOLD_BUSINESS'} onChange={update('legalEntityType')}/>Hộ kinh doanh</label></fieldset>
            <Field className="[&>span:last-child]:hidden" label="Tên pháp lý"><Input disabled={locked||!legalEditable} maxLength={200} placeholder="Tên trên giấy chứng nhận đăng ký" value={form.legalName} onChange={update('legalName')}/></Field>
            <Field className="[&>span:last-child]:hidden" label="Mã số thuế / mã số đăng ký"><Input disabled={locked||!legalEditable} maxLength={80} placeholder="Nhập mã số" value={form.registrationNumber} onChange={update('registrationNumber')}/></Field>
            <div className="sm:col-span-2"><AddressSelector value={form} onChange={next=>{if(!life.current.busy&&!life.current.logoBusy&&legalEditable&&current(captureSessionGeneration(),life.current))setForm(next);}} addressKey="registeredAddress" disabled={locked||!legalEditable} required={false} legacyAddress={form.registeredAddress}/></div>
            <details className="pt-1"><summary className="cursor-pointer text-sm font-semibold text-[var(--bb-muted)]">Thông tin bổ sung (không bắt buộc)</summary><div className="mt-4 grid gap-3 sm:grid-cols-2"><Field className="[&>span:last-child]:hidden" label="Email liên hệ"><Input disabled={locked} type="email" maxLength={254} value={form.contactEmail} onChange={update('contactEmail')}/></Field><Field className="[&>span:last-child]:hidden" label="Số điện thoại liên hệ"><Input disabled={locked} type="tel" maxLength={20} value={form.contactPhone} onChange={update('contactPhone')}/></Field><Field label="Giới thiệu" className="sm:col-span-2 [&>span:last-child]:hidden"><Textarea disabled={locked} maxLength={5000} value={form.description} onChange={update('description')}/></Field></div></details>
          </section>
        </form>
        <section className="space-y-3 border-t border-[var(--bb-border)] p-5">
          <StepTitle number="3">Upload hồ sơ xác minh</StepTitle>
          {business?.id?<LegalDocumentsPanel key={[userId,sessionId,business.id].join(':')} kind="BUSINESS" businessId={business.id} disabled={locked} embedded compact hideSubmit onChanged={record=>setSnapshot(s=>({...s,business:record}))}/>:<div className="rounded-xl border border-dashed border-[var(--bb-border)] bg-[var(--bb-surface-subtle)]"><input ref={legalInput} className="bb-sr-only" type="file" accept="application/pdf,.pdf" disabled={locked} onChange={chooseLegalFile}/><button type="button" disabled={locked} onClick={()=>legalInput.current?.click()} className="flex min-h-24 w-full items-center gap-3 rounded-xl p-4 text-left transition hover:border-[var(--bb-brand)] hover:bg-[var(--bb-brand-soft)] disabled:cursor-not-allowed disabled:opacity-50"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[var(--bb-brand-soft)] text-[var(--bb-brand-strong)]">{pendingLegalFile?<FileCheck2 size={20}/>:<FileUp size={20}/>}</span><span className="min-w-0"><span className="block break-all text-sm font-bold">{pendingLegalFile?.name||'Chọn giấy chứng nhận đăng ký kinh doanh'}</span><span className="mt-1 block text-xs text-[var(--bb-muted)]">PDF · Tối đa 10 MB · Tự động tải lên khi lưu bản nháp</span></span></button></div>}
          <p className="text-xs text-[var(--bb-muted)]">PDF tối đa 10 MB. Hồ sơ được lưu riêng tư và chỉ dùng để Admin xét duyệt.</p>
          <div className="flex justify-end pt-2"><Button loading={saving} disabled={logoBusy} onClick={()=>void save({preventDefault(){}})}>Lưu bản nháp</Button></div>
        </section>
      </Card>
      <Dialog open={logoOpen&&Boolean(logoPreview)} onClose={()=>setLogoOpen(false)} title="Logo thương hiệu" description="Ảnh logo bạn đã chọn hoặc tải lên." size="lg">{logoPreview&&<img src={logoPreview} alt="Xem trước logo thương hiệu" className="mx-auto max-h-[65vh] max-w-full rounded-xl object-contain"/>}</Dialog>
    </>}
  </Page>;
}

function BusinessDraftList({onEdit,revision}){
  const userId=useAuthStore(s=>s.user?.id),sessionId=useAuthStore(s=>s.user?.sessionId),can=useAuthStore(s=>s.can);
  const [state,setState]=useState({loading:true,error:'',items:[],total:0,page:1}),[busyId,setBusyId]=useState(null),[removing,setRemoving]=useState(null);
  const load=async(page=1)=>{setState(s=>({...s,loading:true,error:'',page}));try{const result=await businessApi.getMine(page,20);setState({loading:false,error:'',...result});}catch(error){setState(s=>({...s,loading:false,error:error.message}));}};
  useEffect(()=>{void load(1);},[userId,sessionId,revision]);
  const activate=business=>{const store=useAuthStore.getState();if(store.activeContext().tenantId!==business.id)store.selectBusiness(business.id);};
  const edit=business=>{try{activate(business);onEdit(business.id);}catch(error){toast.error(error.message);}};
  const submit=async business=>{if(busyId)return;try{activate(business);setBusyId(business.id);await documentsApi.submit('BUSINESS',business.id,{});toast.success('Đã gửi hồ sơ pháp lý chờ xét duyệt');await load(state.page);}catch(error){toast.error(error.message);}finally{setBusyId(null);}};
  const remove=async()=>{const business=removing;if(!business||busyId)return;try{activate(business);setBusyId(business.id);await businessApi.remove(business.id);setRemoving(null);toast.success('Đã xóa bản nháp');await authApi.reloadContext();await load(state.page);}catch(error){toast.error(error.message);}finally{setBusyId(null);}};
  return <Page className="max-w-6xl">
    <PageHeader eyebrow={BRAND.business} title="Hồ sơ doanh nghiệp" description="Quản lý các bản nháp và gửi hồ sơ pháp lý cho Admin xét duyệt." actions={<Button onClick={()=>onEdit('new')}><Plus size={17}/>Đăng ký doanh nghiệp</Button>}/>
    {!can('owner.onboard')?<ErrorState title="Bạn không có quyền quản lý hồ sơ doanh nghiệp"/>:state.loading?<Card className="p-5"><Skeleton rows={4}/></Card>:state.error?<Card><ErrorState message={state.error} onRetry={()=>load(state.page)}/></Card>:!state.items.length?<Card className="p-8 text-center"><FileCheck2 className="mx-auto text-[var(--bb-muted)]"/><h2 className="mt-3 font-bold">Chưa có hồ sơ doanh nghiệp</h2><p className="mt-1 text-sm text-[var(--bb-muted)]">Bấm “Đăng ký doanh nghiệp” để tạo bản nháp đầu tiên.</p></Card>:<div className="grid gap-4">{state.items.map(business=>{
      const draft=['DRAFT','REJECTED'].includes(business.status),busy=busyId===business.id;
      return <Card key={business.id} className="relative overflow-hidden"><span className="absolute inset-y-0 left-0 w-1 bg-[var(--bb-brand)]" aria-hidden="true"/><div className="grid min-w-0 gap-4 bg-gradient-to-r from-[var(--bb-brand-soft)]/30 via-transparent to-transparent p-4 pl-5 lg:grid-cols-[minmax(0,1fr)_15rem] lg:items-center lg:px-6 lg:py-5"><div className="min-w-0"><div className="flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[var(--bb-border)] bg-white text-[var(--bb-brand-strong)] shadow-sm"><Building2 size={21}/></span><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="break-words text-lg font-bold">{business.name}</h2><Badge>{business.status}</Badge></div><p className="mt-1 break-words text-sm text-[var(--bb-muted)]">{business.legalName||'Chưa cập nhật tên pháp lý'}</p></div></div><dl className="mt-4 grid gap-2.5 sm:grid-cols-2"><div className="flex min-w-0 gap-2.5 rounded-lg border border-[var(--bb-border)] bg-white/80 p-3"><Hash size={16} className="mt-0.5 shrink-0 text-[var(--bb-brand-strong)]"/><div className="min-w-0"><dt className="text-[11px] font-semibold text-[var(--bb-muted)]">Mã số đăng ký</dt><dd className="mt-1 break-words text-sm font-semibold">{business.registrationNumber||'Chưa cập nhật'}</dd></div></div><div className="flex min-w-0 gap-2.5 rounded-lg border border-[var(--bb-border)] bg-white/80 p-3"><MapPin size={16} className="mt-0.5 shrink-0 text-[var(--bb-brand-strong)]"/><div className="min-w-0"><dt className="text-[11px] font-semibold text-[var(--bb-muted)]">Địa chỉ đăng ký</dt><dd className="mt-1 break-words text-sm font-semibold">{business.registeredAddress||'Chưa cập nhật'}</dd></div></div></dl></div><aside className="rounded-xl border border-[var(--bb-border)] bg-white/90 p-3.5 shadow-sm"><div className="mb-3 flex items-start gap-2"><CheckCircle2 size={17} className={`mt-0.5 shrink-0 ${draft?'text-[var(--bb-brand-strong)]':'text-emerald-600'}`}/><div><p className="text-sm font-bold">{draft?'Hoàn thiện hồ sơ':'Hồ sơ đã được duyệt'}</p><p className="mt-0.5 text-xs leading-4 text-[var(--bb-muted)]">{draft?'Bổ sung thông tin và gửi xét duyệt.':'Bạn có thể quản lý các chi nhánh.'}</p></div></div><div className="flex flex-col gap-2">{draft&&<><Button size="sm" variant="secondary" disabled={Boolean(busyId)} onClick={()=>edit(business)}><Pencil size={15}/>Bổ sung hồ sơ</Button><Button size="sm" loading={busy} disabled={Boolean(busyId)&&!busy} onClick={()=>void submit(business)}><Send size={15}/>Gửi xét duyệt</Button><Button size="sm" variant="ghost" className="text-[var(--bb-danger)]" disabled={Boolean(busyId)} onClick={()=>setRemoving(business)}><Trash2 size={15}/>Xóa bản nháp</Button></>}{business.status==='APPROVED'&&<Link className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-[var(--bb-brand)] px-3 text-sm font-bold text-white transition hover:bg-[var(--bb-brand-strong)]" to="/salon/profile">Quản lý chi nhánh<ArrowRight size={15}/></Link>}</div></aside></div></Card>;
    })}</div>}
    {!state.loading&&state.total>20&&<div className="flex items-center justify-end gap-2"><Button variant="secondary" disabled={Boolean(busyId)||state.page<=1} onClick={()=>load(state.page-1)}>Trang trước</Button><span className="text-sm text-[var(--bb-muted)]">Trang {state.page}</span><Button variant="secondary" disabled={Boolean(busyId)||state.page*20>=state.total} onClick={()=>load(state.page+1)}>Trang sau</Button></div>}
    <Dialog open={Boolean(removing)} onClose={()=>{if(!busyId)setRemoving(null);}} title="Xóa bản nháp doanh nghiệp?" description="Bản nháp sẽ bị ẩn khỏi danh sách và không thể gửi xét duyệt." footer={<><Button variant="secondary" disabled={Boolean(busyId)} onClick={()=>setRemoving(null)}>Hủy</Button><Button variant="danger" loading={Boolean(busyId)} onClick={()=>void remove()}>Xóa bản nháp</Button></>}>{removing&&<p className="text-sm">Bạn đang xóa bản nháp <strong>{removing.name}</strong>.</p>}</Dialog>
  </Page>;
}

export default function BusinessOnboarding(){
  const [editing,setEditing]=useState(null),[revision,setRevision]=useState(0);
  if(editing)return <BusinessDraftEditor draftId={editing} onDone={()=>{setEditing(null);setRevision(value=>value+1);}}/>;
  return <BusinessDraftList revision={revision} onEdit={setEditing}/>;
}
