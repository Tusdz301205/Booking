import {ArrowDown, ArrowRight, BarChart3, CalendarDays, Check, CheckCheck, Clock3, FileCheck2, Scissors, ShieldCheck, Store, UsersRound} from 'lucide-react';
import {Link} from 'react-router-dom';
import {BRAND} from '../../config/brand';
import {PublicShell} from '../../components/layout/PublicShell';
import {HomeMedia} from '../../components/public/HomeMedia';
import {getHomeMedia} from '../../config/homeMedia';
import '../../styles/partner-landing.css';

const capabilities = [
  [CalendarDays, 'Lịch hẹn trong tầm mắt', 'Xem lịch theo ngày, tuần hoặc tháng. Theo dõi xác nhận, phục vụ và các yêu cầu thay đổi ngay tại lịch hẹn.'],
  [Scissors, 'Dịch vụ theo cách của bạn', 'Cập nhật giá, thời lượng, lựa chọn dịch vụ và combo để khách dễ tìm được trải nghiệm phù hợp.'],
  [UsersRound, 'Đội ngũ phối hợp nhịp nhàng', 'Gán dịch vụ, thiết lập giờ làm và lịch nghỉ cho từng nhân viên tại mỗi chi nhánh.'],
  [Clock3, 'Giờ trống được kiểm tra', 'Đối chiếu giờ hoạt động và lịch của nhân viên trước khi tiếp nhận một cuộc hẹn mới.'],
  [BarChart3, 'Hiểu hoạt động của cơ sở', 'Theo dõi số lượng lịch, trạng thái, dịch vụ và đánh giá để có cái nhìn rõ hơn về hoạt động mỗi ngày.'],
  [ShieldCheck, 'Đúng người, đúng phạm vi', 'Chủ doanh nghiệp và lễ tân làm việc theo quyền được cấp, trong đúng doanh nghiệp và chi nhánh.'],
];
const onboarding = [
  ['Tạo tài khoản doanh nghiệp', 'Bắt đầu với tài khoản dành cho chủ cơ sở để quản lý hồ sơ của bạn.'],
  ['Gửi hồ sơ doanh nghiệp', 'Điền thông tin thương hiệu, pháp lý và tải giấy tờ xác minh để gửi xét duyệt.'],
  ['Đăng ký chi nhánh', 'Sau khi doanh nghiệp được duyệt, đăng ký địa chỉ và hồ sơ pháp lý của từng chi nhánh.'],
  ['Chuẩn bị để đón khách', 'Thiết lập dịch vụ, nhân viên và giờ hoạt động. Cơ sở được công khai sau khi hồ sơ được duyệt.'],
];

function AgendaPreview() {
  return <section className="gm-partner-agenda" aria-label="Lịch hẹn minh họa">
    <header><span className="gm-partner-agenda__icon"><CalendarDays size={18} aria-hidden="true"/></span><div><h2>Một ngày tại cơ sở</h2><p>Minh họa lịch hẹn trên GlowMe</p></div><span className="gm-partner-agenda__label">Minh họa</span></header>
    <ol>
      <li><time>09:00</time><div><strong>Chăm sóc da chuyên sâu</strong><span>60 phút · Nhân viên Linh</span></div><span className="gm-partner-agenda__status"><Check size={12} aria-hidden="true"/>Đã xác nhận</span></li>
      <li><time>10:30</time><div><strong>Cắt tóc & tạo kiểu</strong><span>45 phút · Nhân viên An</span></div><span className="gm-partner-agenda__status gm-partner-agenda__status--pending"><Clock3 size={12} aria-hidden="true"/>Chờ xác nhận</span></li>
    </ol>
    <p className="gm-partner-agenda__footnote"><CheckCheck size={15} aria-hidden="true"/>Lịch hẹn, dịch vụ và đội ngũ trong cùng một không gian.</p>
  </section>;
}

export default function BusinessLanding() {
  return <PublicShell compact luxury>
    <div className="gm-partner-page">
      <section className="gm-partner-hero gm-partner-container" aria-labelledby="partner-heading">
        <div className="gm-partner-hero__copy">
          <p className="gm-partner-eyebrow"><span aria-hidden="true"/>{BRAND.business}</p>
          <h1 id="partner-heading"><span>Chăm khách <span className="gm-partner-hero__phrase">chu đáo.</span></span><em>Quản lý <span className="gm-partner-hero__phrase">nhẹ nhàng.</span></em></h1>
          <p className="gm-partner-hero__lead">Bạn dành tâm huyết cho từng trải nghiệm làm đẹp. GlowMe giúp kết nối khách hàng, sắp xếp lịch hẹn và quản lý cơ sở trong một không gian thống nhất.</p>
          <div className="gm-partner-actions">
            <Link className="gm-partner-button" to="/register/business">Đăng ký doanh nghiệp<ArrowRight size={17} aria-hidden="true"/></Link>
            <a className="gm-partner-text-link" href="#partner-start">Tìm hiểu cách bắt đầu<ArrowDown size={15} aria-hidden="true"/></a>
          </div>
          <p className="gm-partner-hero__login">Đã đồng hành cùng GlowMe? <Link to="/login?from=%2Fsalon" state={{from:'/salon'}}>Đăng nhập quản lý<ArrowRight size={13} aria-hidden="true"/></Link></p>
          <div className="gm-partner-hero__assurance"><FileCheck2 size={18} aria-hidden="true"/><p>Thông tin được xét duyệt trước khi công khai.<br/><span>Bạn có thể lưu bản nháp để hoàn thiện hồ sơ sau.</span></p></div>
        </div>
        <div className="gm-partner-hero__visual">
          <HomeMedia src={getHomeMedia('business','hero')} alt="Bàn làm việc với lịch hẹn và dụng cụ chăm sóc tại cơ sở làm đẹp" ratio="4 / 3" eager className="gm-partner-hero__photo"/>
          <AgendaPreview/>
        </div>
      </section>
      <div className="gm-partner-proof"><ul className="gm-partner-container">{['Nhận lịch trực tuyến','Quản lý nhiều chi nhánh','Phân quyền rõ ràng','Hồ sơ được xét duyệt'].map(text=><li key={text}><Check size={15} aria-hidden="true"/>{text}</li>)}</ul></div>
      <section className="gm-partner-features gm-partner-container" aria-labelledby="partner-features-heading">
        <header className="gm-partner-section-heading"><div><p className="gm-partner-eyebrow">Dành thời gian cho điều quan trọng</p><h2 id="partner-features-heading">Một nơi quản lý.<br/><em>Nhiều điều nhẹ đi.</em></h2></div><p>Từ cuộc hẹn đầu tiên đến những lần khách quay lại, các công cụ cùng đồng hành trong công việc mỗi ngày của cơ sở.</p></header>
        <div className="gm-partner-feature-grid">{capabilities.map(([Icon,title,description],index)=><article key={title}><header><span className="gm-partner-feature-icon"><Icon size={22} strokeWidth={1.6} aria-hidden="true"/></span><span className="gm-partner-feature-number" aria-hidden="true">0{index+1}</span></header><h3>{title}</h3><p>{description}</p></article>)}</div>
      </section>
      <section id="partner-start" className="gm-partner-start gm-partner-container" aria-labelledby="partner-start-heading">
        <div className="gm-partner-start__copy"><p className="gm-partner-eyebrow">Cùng bắt đầu</p><h2 id="partner-start-heading">Từng bước đưa<br/><em>cơ sở lên GlowMe.</em></h2><p>Hoàn thiện hồ sơ theo nhịp của bạn. Sau khi doanh nghiệp được duyệt, bạn có thể đăng ký và thiết lập từng chi nhánh.</p><Link className="gm-partner-button gm-partner-button--light" to="/register/business">Bắt đầu đăng ký<ArrowRight size={17} aria-hidden="true"/></Link></div>
        <ol className="gm-partner-steps">{onboarding.map(([title,description],index)=><li key={title}><span className="gm-partner-steps__number">0{index+1}</span><div><h3>{title}</h3><p>{description}</p></div></li>)}</ol>
      </section>
      <section className="gm-partner-cta gm-partner-container" aria-labelledby="partner-cta-heading"><span className="gm-partner-cta__icon" aria-hidden="true"><Store size={25} strokeWidth={1.4}/></span><p className="gm-partner-eyebrow">Không gian của bạn, cùng GlowMe</p><h2 id="partner-cta-heading">Để mỗi cuộc hẹn<br/>là một khởi đầu đẹp.</h2><p>Dành cho salon, spa và các cơ sở chăm sóc sắc đẹp muốn kết nối với khách hàng và quản lý lịch hẹn thuận tiện hơn.</p><Link className="gm-partner-button" to="/register/business">Đăng ký doanh nghiệp<ArrowRight size={17} aria-hidden="true"/></Link><small>Cơ sở chỉ hiển thị công khai sau khi hồ sơ được xét duyệt.</small></section>
    </div>
  </PublicShell>;
}
