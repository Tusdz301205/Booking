import NotificationMenu from '../notifications/NotificationMenu';
import '../../styles/salon-refinement.css';
import '../../styles/workspace-refresh.css';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { MessageCircle, BarChart3, Bell, CalendarCheck, ChevronRight, ClipboardCheck, Clock3, Gift, LayoutDashboard, LogOut, Menu, Sparkles, Star, Store, Tag, UserCog, Users, X } from 'lucide-react';
import { BRAND } from '../../config/brand';
import { BrandLogo } from '../brand/BrandLogo';
import { useAuthStore } from '../../store/authStore';
import { businessApi } from '../../api/apiClient';
import { activeScopes } from '../../utils/authScope.js';
import { IconButton, cx } from '../ui';
import { useUnreadNotifications } from '../../hooks/useUnreadNotifications';
import {useBusinessContextRoute} from './BusinessSelector';
import WorkspaceLoading from './WorkspaceLoading';

const zoneMeta = {
  platform: { base: '/admin', eyebrow: 'Quản trị nền tảng', title: 'Trung tâm vận hành' },
  salon: { base: '/salon', eyebrow: 'Business', title: 'Không gian cơ sở' },
};

const navigation = {
  salon: [
    ['stats', 'Thống kê & báo cáo', BarChart3, ['reports.owner']],
    ['appointments', 'Lịch hẹn', CalendarCheck, ['booking.read']],
    ['messages', 'Tin nhắn', MessageCircle, ['booking.read']],
    ['hours', 'Giờ hoạt động', Clock3, ['branch.manage']],
    ['services', 'Dịch vụ', Sparkles, ['catalog.manage']],
    ['combos', 'Combo dịch vụ', Gift, ['catalog.manage']],
    ['staff', 'Đội ngũ', UserCog, ['staff.manage']],
    ['promotions', 'Khuyến mãi', Tag, ['promotion.manage']],
    ['reviews', 'Đánh giá', Star, ['catalog.manage']],
    ['notifications', 'Thông báo', Bell, ['notification.self']],
    ['profile', 'Hồ sơ cơ sở', Store, ['business.manage']],
    ['onboarding', 'Đăng ký doanh nghiệp', ClipboardCheck, ['owner.onboard']],
    ['account', 'Tài khoản', UserCog],
  ],
  platform: [
    ['finance', 'Tài chính', BarChart3, ['account.self']],
    ['', 'Tổng quan', LayoutDashboard, ['reports.admin']],
    ['salons', 'Doanh nghiệp & chi nhánh', Store, ['admin.approve']],
    ['users', 'Người dùng', Users, ['admin.accounts']],
    ['appointments', 'Lịch hẹn', CalendarCheck, ['reports.admin']],
    ['reports', 'Báo cáo', BarChart3, ['reports.admin']],
    ['notifications', 'Thông báo', Bell, ['notification.self']],
    ['profile', 'Tài khoản', UserCog, ['account.self']],
  ],
};

const roleLabels = { PLATFORM_ADMIN: 'Quản trị hệ thống', BUSINESS_OWNER: 'Chủ cơ sở', RECEPTIONIST: 'Lễ tân' };

const roleNavigation = {
  RECEPTIONIST: new Set(['messages', 'appointments', 'change-requests', 'notifications', 'account']),
};

const roleSpaceTitles = {
  BUSINESS_OWNER: 'Không gian doanh nghiệp',
  RECEPTIONIST: 'Quầy lễ tân',
  PLATFORM_ADMIN: 'Trung tâm vận hành nền tảng',
};

const ownerLabels = { '': 'Tổng quan', services: 'Dịch vụ', staff: 'Nhân viên', stats: 'Thống kê & báo cáo' };

function resolveMainRole(user, zone) {
  const codes = new Set([...activeScopes(user).map((scope) => scope.code), ...(user?.onboardingRequired&&user.workspace==='SALON'?['BUSINESS_OWNER']:[])]);
  const order = zone === 'platform'
    ? ['PLATFORM_ADMIN']
    : ['BUSINESS_OWNER', 'RECEPTIONIST'];
  return order.find((role) => codes.has(role));
}

export function AppShell({ zone, children, availablePaths }) {
  if(!Object.hasOwn(zoneMeta,zone))throw new Error('Không gian Web không hợp lệ');
  const businessContext=useBusinessContextRoute(zone);
  const unread = useUnreadNotifications();
  const [mobileOpen, setMobileOpen] = useState(false);
  const sidebarRef = useRef(null);
  const menuTriggerRef = useRef(null);
  const [ownerRestricted, setOwnerRestricted] = useState(false);
  const [businessApproved, setBusinessApproved] = useState(false);
  const [approvalBusinessId,setApprovalBusinessId]=useState(null);
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const businessId=useAuthStore(s=>s.activeContext().tenantId);
  const navigationHref=path=>(path?`${zoneMeta[zone].base}/${path}`:zoneMeta[zone].base)+(zone==='salon'&&businessId?'?'+new URLSearchParams({businessId}):'');
  const can = useAuthStore((s) => s.can);
  const logout = useAuthStore((s) => s.logout);
  const baseMeta = zoneMeta[zone];
  const mainRole = resolveMainRole(user, zone);
  const meta = { ...baseMeta, title: roleSpaceTitles[mainRole] || baseMeta.title };
  useEffect(() => {
    let active = true;
    if (zone !== 'salon' || mainRole !== 'BUSINESS_OWNER'||!businessContext.ready) {
      setOwnerRestricted(false);
      setBusinessApproved(false);
      return () => { active = false; };
    }
    setOwnerRestricted(true);
    businessApi.getMyOnboarding(businessId)
      .then((business) => {
        if (active) {
          const approved = business?.status==='APPROVED';
          setOwnerRestricted(!approved);
          setBusinessApproved(approved);
          setApprovalBusinessId(businessId);
        }
      })
      .catch(() => {
        if (active) {
          setOwnerRestricted(true);
          setBusinessApproved(false);
        }
      });
    return () => { active = false; };
  }, [mainRole, zone, businessId,businessContext.ready]);
  const approvalReady=mainRole!=='BUSINESS_OWNER'||businessContext.ready&&approvalBusinessId===businessId;

  const items = useMemo(() => navigation[zone].filter(([path, , , permissions]) => {
    if(availablePaths&&!availablePaths.includes(path))return false;
    if ((ownerRestricted||!approvalReady) && !['onboarding', 'notifications', 'account'].includes(path)) return false;
    if (permissions && !permissions.some((code) => can(code))) return false;
    return !!mainRole && (!roleNavigation[mainRole] || roleNavigation[mainRole].has(path));
  }), [availablePaths,businessApproved, can, mainRole, ownerRestricted, zone,approvalReady]);
  const navLabel = (path, label) => mainRole === 'BUSINESS_OWNER' ? ownerLabels[path] || label : label;
  const initials = (user?.fullName || user?.email || 'BB').split(/\s+/).filter(Boolean).slice(-2).map((part) => part[0]).join('').toUpperCase();

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const desktop = window.matchMedia('(min-width: 1024px)');
    if (desktop.matches) { setMobileOpen(false); return undefined; }
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    const focusable = () => [...(sidebarRef.current?.querySelectorAll('a[href], button:not([disabled]), [tabindex="0"]') || [])]
      .filter((element) => element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden');
    focusable()[0]?.focus();
    const keydown = (event) => {
      if (event.key === 'Escape') { setMobileOpen(false); return; }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) { event.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1];
      const outside = !sidebarRef.current?.contains(document.activeElement);
      if (outside || event.shiftKey && document.activeElement === first || !event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    const resize = (event) => { if (event.matches) setMobileOpen(false); };
    desktop.addEventListener('change', resize);
    document.addEventListener('keydown', keydown);
    document.body.style.overflow = 'hidden';
    return () => {
      desktop.removeEventListener('change', resize);
      document.removeEventListener('keydown', keydown);
      document.body.style.overflow = previousOverflow;
      const trigger = menuTriggerRef.current?.querySelector('button');
      if (!desktop.matches && trigger) trigger.focus();
      else if (previousFocus?.isConnected && previousFocus.getClientRects().length && getComputedStyle(previousFocus).visibility !== 'hidden') previousFocus.focus();
    };
  }, [mobileOpen]);
  const signOut = async () => {
    try{if(await logout())navigate('/login',{replace:true});}
    catch(error){navigate('/login',{replace:true,state:{logoutError:error.message||'Chưa thể kết thúc phiên. Vui lòng thử lại.'}});}
  };

  return <div className={`bb-app-shell bb-app-shell--${zone} min-h-screen bg-[var(--bb-canvas)] text-[var(--bb-ink)] lg:grid lg:grid-cols-[272px_minmax(0,1fr)]`}>
    <a href="#main-content" className="bb-sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[var(--z-toast)] focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:shadow-lg">Bỏ qua điều hướng</a>
    {mobileOpen && <button className="fixed inset-0 z-[var(--z-sticky)] bg-[var(--color-overlay)] lg:hidden" onClick={() => setMobileOpen(false)} aria-label="Đóng menu" />}
    <aside ref={sidebarRef} onTransitionEnd={(event) => {
      if (event.target === event.currentTarget && ['transform', 'translate'].includes(event.propertyName) && mobileOpen && !window.matchMedia('(min-width: 1024px)').matches && !event.currentTarget.contains(document.activeElement)) {
        event.currentTarget.querySelector('button:not([disabled]), a[href]')?.focus();
      }
    }} className={cx('bb-app-sidebar bb-app-sidebar--light fixed inset-y-0 left-0 z-[var(--z-modal)] flex w-[min(86vw,304px)] flex-col border-r border-[var(--bb-border)] text-[var(--bb-ink)] transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:w-auto lg:translate-x-0', mobileOpen ? 'translate-x-0 visible' : '-translate-x-full invisible lg:visible')} aria-label="Điều hướng chính">
      <div className="bb-app-sidebar__brand flex min-h-20 items-center gap-3 border-b border-[var(--bb-border)] px-5"><BrandLogo size={40} subtitle={meta.eyebrow} /><IconButton label="Đóng menu" className="ml-auto text-[var(--bb-muted)] hover:bg-[var(--bb-surface-subtle)] lg:hidden" onClick={() => setMobileOpen(false)}><X size={19} /></IconButton></div>
      <nav className="bb-scrollbar flex-1 space-y-1 overflow-y-auto p-3">{items.map(([path, label, Icon]) => <NavLink key={path || 'home'} end={!path} to={navigationHref(path)} onClick={() => setMobileOpen(false)} className={({ isActive }) => cx('bb-app-nav-link group flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium text-[var(--bb-ink-soft)] transition-colors hover:bg-[var(--bb-brand-soft)] hover:text-[var(--bb-brand-strong)]', isActive && 'bb-app-nav-link--active bg-[var(--bb-brand-soft)] font-semibold text-[var(--bb-brand-strong)]')}><Icon size={18} aria-hidden="true" /><span className="min-w-0 flex-1 break-words py-2 leading-snug">{navLabel(path, label)}</span><ChevronRight size={14} className="shrink-0 opacity-0 transition-opacity group-hover:opacity-70" /></NavLink>)}</nav>
      <div className="border-t border-[var(--bb-border)] p-3"><button onClick={signOut} className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-[var(--bb-ink-soft)] transition-colors hover:bg-[var(--bb-surface-subtle)] hover:text-[var(--bb-danger)]"><LogOut size={18} />Đăng xuất</button></div>
    </aside>
    <div className="min-w-0"><header className="sticky top-0 z-30 flex min-h-16 items-center gap-3 border-b border-[var(--bb-border)] bg-white/95 px-3 backdrop-blur sm:px-5 lg:px-8"><span ref={menuTriggerRef} className="inline-flex lg:hidden"><IconButton label="Mở menu" onClick={() => setMobileOpen(true)}><Menu size={21} /></IconButton></span><div className="min-w-0 flex-1"><p className="break-words text-sm font-bold leading-snug sm:text-base"><span className="sm:hidden">{zone === 'platform' ? `Quản trị ${BRAND.name}` : meta.title}</span><span className="hidden sm:inline">{meta.title}</span></p><p className="hidden truncate text-xs text-[var(--bb-muted)] sm:block">{roleLabels[mainRole] || mainRole || `Tài khoản ${BRAND.name}`}</p></div>{(!availablePaths||availablePaths.includes('notifications')) && <NotificationMenu href={navigationHref('notifications')} unread={unread}/>}<button disabled={Boolean(availablePaths&&!availablePaths.includes(zone==='salon'?'account':'profile'))} onClick={() => navigate(navigationHref(zone === 'salon' ? 'account' : 'profile'))} className="flex min-h-11 items-center gap-2 rounded-lg px-1.5 text-left hover:bg-[var(--bb-surface-subtle)]"><span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--bb-brand-soft)] text-xs font-bold text-[var(--bb-brand-strong)]">{initials}</span><span className="hidden max-w-44 sm:block"><span className="block truncate text-xs font-bold">{user?.fullName || 'Chưa cập nhật'}</span><span className="block truncate text-[11px] text-[var(--bb-muted)]">{user?.email}</span></span></button></header><main id="main-content" tabIndex="-1" className="min-h-[calc(100vh-4rem)] p-4 sm:p-6 lg:p-8">{businessContext.control}{businessContext.ready?<React.Suspense fallback={<WorkspaceLoading/>}>{children}</React.Suspense>:null}</main></div>
  </div>;
}
