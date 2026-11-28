import React from 'react';
import {CalendarDays, Eye, Layers3, Pencil, Tag, Trash2, Zap} from 'lucide-react';
import {Badge, Button, Card} from '../ui';
import {formatCatalogPrice} from '../catalog/ServiceEditor';
import '../../styles/owner-promotions.css';

const day=value=>new Date(value).toLocaleDateString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric'});
const clock=value=>new Date(value).toLocaleTimeString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',hour12:false});

export default function PromotionCard({item,scope,disabled,onDetail,onEdit,onArchive}) {
  const amount=item.type==='PERCENT'?`${new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2}).format(Number(item.value))}%`:formatCatalogPrice(item.value);
  return <Card as="article" className="bb-promotion-card" aria-label={item.name}>
    <header className="bb-promotion-card__header"><span className="bb-promotion-card__icon" aria-hidden="true"><Tag size={20} strokeWidth={1.7}/></span><div><h2>{item.name}</h2><p>{scope}</p></div><Badge tone={item.active?'success':'neutral'}>{item.active?'Được bật':'Tạm ngưng'}</Badge></header>
    {item.code&&<p className="px-1 text-sm">Mã ưu đãi: <strong className="tracking-wider">{item.code}</strong></p>}
    <div className="bb-promotion-card__offer"><span>Mức ưu đãi</span><strong>Giảm {amount}</strong><span>{item.type==='PERCENT'?'Giảm theo phần trăm':'Giảm theo số tiền cố định'}</span></div>
    <section className="bb-promotion-card__schedule" aria-label="Thời gian áp dụng"><h3><CalendarDays size={14} aria-hidden="true"/>Thời gian áp dụng <span>Giờ Việt Nam</span></h3><dl>{[['Bắt đầu',item.startsAt],['Kết thúc',item.endsAt]].map(([label,value])=><div key={label}><dt>{label}</dt><dd><time dateTime={value}>{day(value)}<span>{clock(value)}</span></time></dd></div>)}</dl></section>
    <div className="bb-promotion-card__rules"><p><Layers3 size={15} aria-hidden="true"/><span>{item.targets.targetMode==='ALL'?'Tất cả dịch vụ và combo':`${item.targets.serviceCount} dịch vụ · ${item.targets.comboCount} combo`}</span></p><p><Zap size={15} aria-hidden="true"/><span>{item.autoApply?'Tự động áp dụng khi đặt lịch':'Đã tắt tự động áp dụng'}</span></p></div>
    <footer className="bb-promotion-card__actions"><Button size="sm" variant="secondary" disabled={disabled} onClick={onDetail}><Eye size={14}/>Chi tiết</Button><Button size="sm" variant="secondary" disabled={disabled} onClick={onEdit}><Pencil size={14}/>Chỉnh sửa</Button><Button size="sm" variant="ghost" className="bb-promotion-card__archive text-[var(--bb-danger)]" disabled={disabled} onClick={onArchive}><Trash2 size={14}/>Lưu trữ</Button></footer>
  </Card>;
}
