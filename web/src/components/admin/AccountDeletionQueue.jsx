import {useAdminResource} from '../../hooks/useAdminResource';
import {api} from '../../api/apiClient';
import {AlertCircle,CheckCircle2,Clock3,RefreshCw,Trash2,UserRound} from 'lucide-react';
import {Button} from '../ui';
import '../../styles/account-deletion-queue.css';

export default function AccountDeletionQueue(){
 const r=useAdminResource({permission:'admin.accounts',resourceKey:'account-deletions',read:()=>api.get('/admin/account-deletion-requests')});
 return <section className="bb-deletion-queue" aria-labelledby="deletion-queue-title">
  <header className="bb-deletion-queue__header"><span className="bb-deletion-queue__icon"><Trash2 size={21} aria-hidden="true"/></span><div className="bb-deletion-queue__heading"><div><h2 id="deletion-queue-title">Yêu cầu xóa tài khoản</h2>{r.ready&&<span className="bb-deletion-queue__count">{r.value.length} chờ xử lý</span>}</div><p>Theo dõi và rà soát các yêu cầu từ người dùng.</p></div><Button variant="secondary" disabled={r.loading||!r.allowed} onClick={()=>r.reload()}><RefreshCw size={16} aria-hidden="true" className={r.loading?'animate-spin motion-reduce:animate-none':''}/>Tải lại yêu cầu</Button></header>
  <div className="bb-deletion-queue__body" aria-busy={r.loading}>
   {!r.allowed?<div className="bb-deletion-queue__error" role="alert"><AlertCircle size={20} aria-hidden="true"/><p>Bạn không có quyền xem yêu cầu xóa tài khoản.</p></div>:r.error?<div className="bb-deletion-queue__error" role="alert"><AlertCircle size={20} aria-hidden="true"/><p>{r.error}</p></div>:r.loading?<p className="bb-deletion-queue__loading" role="status">Đang tải yêu cầu xóa tài khoản…</p>:r.ready&&!r.value.length?<div className="bb-deletion-queue__empty"><span><CheckCircle2 size={25} aria-hidden="true"/></span><div><h3>Không có yêu cầu chờ xử lý</h3><p>Các yêu cầu xóa tài khoản mới sẽ xuất hiện tại đây.</p></div></div>:r.ready&&<>
    <p className="bb-deletion-queue__note">Rà soát số dư, cọc, lịch hẹn và dữ liệu cần lưu trước khi xử lý. Hiển thị tối đa 100 yêu cầu lâu nhất.</p>
    <ul className="bb-deletion-queue__list">{r.value.map(row=><li key={row.id}><span className="bb-deletion-queue__avatar"><UserRound size={19} aria-hidden="true"/></span><div className="bb-deletion-queue__user"><strong>{row.fullName}</strong><p>{row.email}</p><small>Mã yêu cầu: <code>{row.id}</code></small></div><time dateTime={row.createdAt}><Clock3 size={14} aria-hidden="true"/>{new Date(row.createdAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'})}</time></li>)}</ul>
   </>}
  </div>
 </section>;
}
