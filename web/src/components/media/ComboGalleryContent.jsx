import StableSurface from '../ui/StableSurface';
import React from 'react';
import {Gift, ImagePlus, Images, RefreshCw} from 'lucide-react';
import {Badge, Button, ErrorState, Skeleton} from '../ui';
import MediaUpload from './MediaUpload';
import PrivateMediaPreview from './PrivateMediaPreview';
import '../../styles/combo-photos.css';

export default function ComboGalleryContent({businessId,branchId,targetId,name,scope,page,resource,locked,currentDecision,editable,onUploaded,onBusyChange,onDecision,onPage}) {
  return <StableSurface as="div" className="bb-combo-photos">
    <header className="bb-combo-photos__summary"><span className="bb-combo-photos__icon" aria-hidden="true"><Gift size={24} strokeWidth={1.6}/></span><div><p>COMBO DỊCH VỤ</p><h3>{name}</h3></div><span className="bb-combo-photos__count">{resource.ready?`${resource.value.total} ảnh`:'Đang tải ảnh…'}</span></header>
    <div className="bb-combo-photos__layout">
      <aside className="bb-combo-photos__upload"><h3><ImagePlus size={17} aria-hidden="true"/>Thêm ảnh combo</h3><p>Giới thiệu các dịch vụ trong gói, không gian thực hiện hoặc trải nghiệm khách hàng.</p><MediaUpload key={scope} businessId={businessId} branchId={branchId??null} purpose="PROMOTIONAL" targetKey={scope} label="Chọn ảnh giới thiệu combo" disabled={!resource.ready||resource.busy||Boolean(currentDecision)} onUploaded={onUploaded} onBusyChange={onBusyChange}/><div className="bb-combo-photos__tip"><strong>Gợi ý chọn ảnh</strong><p>Ảnh ngang giúp giới thiệu trọn gói dịch vụ. Ưu tiên ảnh rõ nét, cùng phong cách và ít chữ.</p></div><p>Ảnh mới được lưu riêng tư. Dùng “Hiển thị & thứ tự” để chọn cách công khai.</p></aside>
      <section className="bb-combo-photos__library" aria-label="Danh sách ảnh combo"><header><h3>Bộ ảnh giới thiệu</h3><Button size="sm" variant="ghost" disabled={locked||Boolean(currentDecision)} onClick={()=>{if(editable()&&!currentDecision)void resource.reload();}}><RefreshCw size={14}/>Làm mới</Button></header>
        {resource.error?<>{resource.lastMutation&&<p role="status" className="mb-3 text-sm">Ảnh đã cập nhật; chưa tải lại được bộ ảnh.</p>}<ErrorState message={resource.error} onRetry={resource.reload}/></>:!resource.ready?<Skeleton rows={3}/>:<>
          {!resource.value.items.length?<div className="bb-combo-photos__empty"><Images size={32} strokeWidth={1.4} aria-hidden="true"/><strong>Combo chưa có ảnh giới thiệu</strong><p>Thêm ảnh để khách dễ hình dung các dịch vụ và trải nghiệm trong gói.</p></div>:<div className="bb-combo-photos__grid">{resource.value.items.map((item,index)=><figure key={item.id} className="bb-combo-photo"><div className="bb-combo-photo__preview"><PrivateMediaPreview businessId={businessId} branchId={branchId} mediaId={item.mediaId} purpose="PROMOTIONAL" revision={JSON.stringify([resource.key,item.active,item.sortOrder])} label={'Ảnh combo '+name} disabled={locked}/></div><figcaption><div className="bb-combo-photo__caption"><strong>Ảnh {(page-1)*resource.value.limit+index+1}</strong><Badge tone={item.active?'success':'neutral'}>{item.active?'Cho phép công khai':'Riêng tư'}</Badge></div><p>Thứ tự hiển thị: {item.sortOrder}</p><div className="bb-combo-photo__actions"><Button size="sm" variant="secondary" disabled={locked} onClick={()=>{if(editable())onDecision({key:resource.key,item,remove:false});}}>Hiển thị & thứ tự</Button><Button size="sm" variant="ghost" className="text-[var(--bb-danger)]" disabled={locked} onClick={()=>{if(editable())onDecision({key:resource.key,item,remove:true});}}>Gỡ ảnh</Button></div></figcaption></figure>)}</div>}
          {resource.value.total>resource.value.limit&&<div className="bb-combo-photos__pagination"><span>Trang {page} · {resource.value.total} ảnh</span><div className="flex gap-2"><Button size="sm" variant="secondary" disabled={locked||Boolean(currentDecision)||page<=1} onClick={()=>{if(editable()&&!currentDecision&&page>1)onPage({scope,page:page-1});}}>Trang trước</Button><Button size="sm" variant="secondary" disabled={locked||Boolean(currentDecision)||page*resource.value.limit>=resource.value.total} onClick={()=>{if(editable()&&!currentDecision&&page*resource.value.limit<resource.value.total)onPage({scope,page:page+1});}}>Trang sau</Button></div></div>}
          {resource.mutationError&&<p role="alert" className="mt-3 text-sm text-[var(--bb-danger)]">{resource.mutationError}</p>}
        </>}
      </section>
    </div>
  </StableSurface>;
}
