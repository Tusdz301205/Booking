import {Bell,CalendarCheck,CalendarDays,ChevronRight,Heart,MessageCircle,TicketPercent,Trash2,UserRound,Wallet} from 'lucide-react';
import {NavLink} from 'react-router-dom';
import '../../styles/shared-account-menu.css';

export const accountGroups=[{label:'Lịch hẹn & trải nghiệm',items:[
 ['/customer/bookings','Lịch hẹn của tôi',CalendarCheck,'Theo dõi lịch và đánh giá dịch vụ'],
 ['/customer/messages','Tin nhắn',MessageCircle,'Trao đổi với chi nhánh'],
 ['/customer/waitlist','Danh sách chờ',CalendarDays,'Nhận lời mời khi có giờ phù hợp'],
 ['/customer/recurring','Kế hoạch định kỳ',CalendarDays,'Quản lý chuỗi lịch chăm sóc'],
 ['/customer/saved','Dịch vụ đã lưu',Heart,'Những trải nghiệm bạn yêu thích'],
 ['/customer/wallet','Ví GlowMe',Wallet,'Số dư và cọc giữ chỗ'],
 ['/customer/offers','Ưu đãi',TicketPercent,'Khám phá ưu đãi dành cho bạn'],
]},{label:'Tài khoản',items:[
 ['/customer/profile','Hồ sơ cá nhân',UserRound,'Thông tin và cài đặt tài khoản'],
 ['/account-deletion','Yêu cầu xóa tài khoản',Trash2,'Quản lý yêu cầu xóa dữ liệu cá nhân'],
 ['/customer/notifications','Thông báo',Bell,'Cập nhật về lịch hẹn của bạn'],
]}];
export default function AccountMenuLinks({onNavigate,variant='customer'}){
 return <nav className={`gm-account-links bb-customer-account__groups gm-account-links--${variant}`} aria-label="Chức năng tài khoản">{accountGroups.map(group=><section key={group.label} className="bb-customer-account__group"><h2>{group.label}</h2><div>{group.items.map(([to,label,Icon,description])=><NavLink key={to} to={to} onClick={onNavigate} className={({isActive})=>'bb-customer-account__item gm-account-links__item'+(isActive?' bb-customer-account__item--active':'')}><span className="bb-customer-account__item-icon" aria-hidden="true"><Icon size={18}/></span><span className="gm-account-links__copy"><strong>{label}</strong><small>{description}</small></span><ChevronRight size={14} aria-hidden="true"/></NavLink>)}</div></section>)}</nav>;
}
