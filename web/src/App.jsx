import AccountDeletion from './pages/AccountDeletion';
import CustomerWallet from './components/payments/CustomerWallet';
import AdminFinance from './components/payments/AdminFinance';
import React,{useEffect,useLayoutEffect} from 'react';
import {BrowserRouter,Routes,Route,Navigate,Outlet,Link,useLocation,useParams} from 'react-router-dom';
import {Toaster} from 'react-hot-toast';
import {useAuthStore} from './store/authStore';
import {SalonShell} from './components/layout/SalonShell';
import {PlatformShell} from './components/layout/PlatformShell';
import {ErrorState} from './components/ui';
import {CustomerShell} from './components/layout/CustomerShell';
import NotificationInboxLoading from './components/notifications/NotificationInboxLoading';
import {sessionHome} from './utils/registrationIntent';

const lazyNamed=(loader,name)=>React.lazy(()=>loader().then(module=>({default:module[name]})));
const LoginScreen=lazyNamed(()=>import('./pages/Login/LoginScreen'),'LoginScreen');
const RegisterScreen=lazyNamed(()=>import('./pages/Login/RegisterScreen'),'RegisterScreen');
const ForgotPassword=lazyNamed(()=>import('./pages/Login/AuthActionPages'),'ForgotPassword');
const ResetPassword=lazyNamed(()=>import('./pages/Login/AuthActionPages'),'ResetPassword');
const ProfileSettings=React.lazy(()=>import('./pages/ProfileSettings'));
const BusinessOnboarding=React.lazy(()=>import('./pages/Salon/BusinessOnboarding'));
const SalonProfile=React.lazy(()=>import('./pages/Salon/SalonProfile'));
const SalonServices=React.lazy(()=>import('./pages/Salon/SalonServices'));
const SalonStaff=React.lazy(()=>import('./pages/Salon/SalonStaff'));
const StaffDetail=React.lazy(()=>import('./pages/Salon/StaffDetail'));
const SalonCombos=React.lazy(()=>import('./pages/Salon/SalonCombos'));
const SalonPromotions=React.lazy(()=>import('./pages/Salon/SalonPromotions'));
const SalonAppointments=React.lazy(()=>import('./pages/Salon/SalonAppointments'));
const SalonReviews=React.lazy(()=>import('./pages/Salon/SalonReviews'));
const SalonOverview=React.lazy(()=>import('./pages/Salon/SalonOverview'));
const SalonHours=React.lazy(()=>import('./pages/Salon/SalonHours'));
const NotificationCenter=React.lazy(()=>import('./components/notifications/NotificationCenter'));
const NotificationDestination=React.lazy(()=>import('./components/notifications/NotificationDestination'));
const SalonMedia=React.lazy(()=>import('./pages/Salon/SalonMedia'));
const AdminUsers=React.lazy(()=>import('./pages/Admin/AdminUsers'));
const AdminUserDetail=lazyNamed(()=>import('./pages/Admin/AdminUsers'),'AdminUserDetail');
const AdminSalons=React.lazy(()=>import('./pages/Admin/AdminSalons'));
const AdminApprovalDetailRoute=lazyNamed(()=>import('./pages/Admin/AdminSalons'),'AdminApprovalDetailRoute');
const AdminOverview=React.lazy(()=>import('./pages/Admin/AdminOverview'));
const AdminReports=React.lazy(()=>import('./pages/Admin/AdminReports'));
const ChatInbox=React.lazy(()=>import('./components/chat/ChatInbox'));
const CustomerProfile=React.lazy(()=>import('./pages/Customer/CustomerProfile'));
const CustomerSaved=React.lazy(()=>import('./pages/Customer/CustomerSaved'));
const CustomerOffers=React.lazy(()=>import('./pages/Customer/CustomerOffers'));
const CustomerRecurring=React.lazy(()=>import('./pages/Customer/CustomerRecurring'));
const CustomerWaitlist=React.lazy(()=>import('./pages/Customer/CustomerWaitlist'));
const CustomerBookings=React.lazy(()=>import('./pages/Customer/CustomerBookings'));
const CustomerBooking=React.lazy(()=>import('./pages/Customer/CustomerBooking'));
const PublicHome=React.lazy(()=>import('./pages/Public/PublicHome'));
const BusinessLanding=React.lazy(()=>import('./pages/Public/BusinessLanding'));
const PublicBranchDetail=React.lazy(()=>import('./pages/Public/PublicBranchDetail'));
const PublicServiceDetail=lazyNamed(()=>import('./pages/Public/PublicDetails'),'PublicServiceDetail');
const PublicStaffDetail=lazyNamed(()=>import('./pages/Public/PublicDetails'),'PublicStaffDetail');
const PublicNotFound=lazyNamed(()=>import('./pages/Public/PublicNotFound'),'PublicNotFound');

function RouteFallback(){return <div role="status" aria-live="polite" className="mx-auto mt-10 w-full max-w-5xl animate-pulse px-5"><span className="sr-only">Đang tải trang…</span><div className="mb-4 h-8 w-56 rounded-lg bg-slate-200"/><div className="h-48 rounded-2xl bg-slate-100"/></div>;}
export function AuthBootstrap({children}){
 const initialized=useAuthStore(s=>s.initialized),initialize=useAuthStore(s=>s.initialize);
 useEffect(()=>{void initialize();},[initialize]);return initialized?children:<RouteFallback/>;
}
export function RouteError({forbidden=false}){
 const user=useAuthStore(s=>s.user);
 return <main className="mx-auto max-w-2xl p-8"><ErrorState title={forbidden?'Bạn không có quyền truy cập trang này':'Không tìm thấy trang'} message={forbidden?'Tài khoản hiện tại không có quyền thực hiện thao tác này.':'Kiểm tra lại địa chỉ hoặc quay về không gian của bạn.'}/><Link className="underline" to={sessionHome(user)}>Quay về</Link></main>;
}
export function ProtectedRoute({role,permission,children}){
 const {user,isAuthenticated,can}=useAuthStore(),location=useLocation();
 if(!isAuthenticated())return <Navigate to="/login" replace state={{from:location.pathname+(location.search||'')+(location.hash||'')}}/>;
 if(user?.sessionType!==role||!can(permission||'account.self'))return <RouteError forbidden/>;
 return children||<Outlet/>;
}
export function WorkspaceHome({role}){const user=useAuthStore(s=>s.user),location=useLocation();return <Navigate to={{pathname:role==='admin'?'/admin/profile':user?.onboardingRequired?'/salon/onboarding':'/salon/account',search:location.search,hash:location.hash}} replace state={location.state}/>;}
export function SalonHome(){const can=useAuthStore(s=>s.can),location=useLocation();return can('reports.owner')?<Navigate to={{pathname:'/salon/stats',search:location.search,hash:location.hash}} replace state={location.state}/>:<WorkspaceHome role="salon"/>;}
export function AdminTargetRoute({param,children}){const params=useParams();return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params[param]??'')?children:<RouteError/>;}
export function PublicTargetRoute({children}){const {id}=useParams();return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id??'')?children:<PublicNotFound/>;}
function CustomerNotificationRoute(){useLayoutEffect(()=>{window.scrollTo({top:0,left:0,behavior:'instant'});},[]);return <CustomerShell><React.Suspense fallback={<NotificationInboxLoading/>}><NotificationCenter embedded/></React.Suspense></CustomerShell>;}
export function AppRoutes(){return <React.Suspense fallback={<RouteFallback/>}><Routes><Route path="/account-deletion" element={<AccountDeletion/>}/>
 <Route path="/" element={<PublicHome/>}/>
 <Route path="/explore" element={<PublicHome exploreMode/>}/>
 <Route path="/for-business" element={<BusinessLanding/>}/>
 <Route path="/explore/branches/:id" element={<PublicTargetRoute><PublicBranchDetail/></PublicTargetRoute>}/>
 <Route path="/explore/services/:id" element={<PublicTargetRoute><PublicServiceDetail/></PublicTargetRoute>}/>
 <Route path="/explore/staff/:id" element={<PublicTargetRoute><PublicStaffDetail/></PublicTargetRoute>}/>
 <Route element={<ProtectedRoute role="customer"><CustomerShell><React.Suspense fallback={<RouteFallback/>}><Outlet/></React.Suspense></CustomerShell></ProtectedRoute>}>
 <Route path="/customer/messages" element={<ProtectedRoute role="customer" permission="customer.booking"><ChatInbox/></ProtectedRoute>}/>
 <Route path="/customer/waitlist" element={<ProtectedRoute role="customer" permission="customer.booking"><CustomerWaitlist/></ProtectedRoute>}/>
 <Route path="/customer/wallet" element={<ProtectedRoute role="customer" permission="customer.booking"><CustomerWallet/></ProtectedRoute>}/>
 <Route path="/customer/profile" element={<ProtectedRoute role="customer" permission="account.self"><CustomerProfile/></ProtectedRoute>}/>
 <Route path="/customer/saved" element={<ProtectedRoute role="customer" permission="customer.saved"><CustomerSaved/></ProtectedRoute>}/>
 <Route path="/customer/offers" element={<ProtectedRoute role="customer" permission="account.self"><CustomerOffers/></ProtectedRoute>}/>
 <Route path="/customer/recurring" element={<ProtectedRoute role="customer" permission="customer.booking"><CustomerRecurring/></ProtectedRoute>}/>
 <Route path="/customer/notifications" element={<ProtectedRoute role="customer" permission="notification.self"><CustomerNotificationRoute/></ProtectedRoute>}/>
 <Route path="/customer/bookings" element={<ProtectedRoute role="customer" permission="customer.booking"><CustomerBookings/></ProtectedRoute>}/>
 <Route path="/customer/book" element={<ProtectedRoute role="customer" permission="customer.booking"><CustomerBooking/></ProtectedRoute>}/>
 </Route>
 <Route path="/login" element={<LoginScreen showExplore/>}/>
 <Route path="/register/customer" element={<RegisterScreen accountType="CUSTOMER"/>}/><Route path="/register" element={<RegisterScreen/>}/><Route path="/register/business" element={<RegisterScreen/>}/>
 <Route path="/forgot-password" element={<ForgotPassword/>}/><Route path="/reset-password" element={<ResetPassword/>}/>
 <Route path="/salon" element={<ProtectedRoute role="salon"><SalonShell availablePaths={['','stats','onboarding','profile','services','staff','combos','promotions','appointments','hours','messages','change-requests','media','notifications','reviews','account']}><Outlet/></SalonShell></ProtectedRoute>}>
  <Route index element={<SalonHome/>}/><Route path="account" element={<ProfileSettings/>}/>
  <Route path="stats" element={<ProtectedRoute role="salon" permission="reports.owner"><SalonOverview/></ProtectedRoute>}/>
  <Route path="messages" element={<ProtectedRoute role="salon" permission="booking.read"><ChatInbox scope="branch"/></ProtectedRoute>}/>
  <Route path="hours" element={<ProtectedRoute role="salon" permission="branch.manage"><SalonHours/></ProtectedRoute>}/>
  <Route path="onboarding" element={<ProtectedRoute role="salon" permission="owner.onboard"><BusinessOnboarding/></ProtectedRoute>}/><Route path="*" element={<RouteError/>}/>
  <Route path="profile" element={<ProtectedRoute role="salon" permission="branch.manage"><NotificationDestination kind="BRANCH"><SalonProfile/></NotificationDestination></ProtectedRoute>}/>
  <Route path="services" element={<ProtectedRoute role="salon" permission="catalog.manage"><SalonServices/></ProtectedRoute>}/>
  <Route path="staff" element={<ProtectedRoute role="salon" permission="staff.manage"><SalonStaff/></ProtectedRoute>}/>
  <Route path="staff/:staffId" element={<ProtectedRoute role="salon" permission="staff.manage"><StaffDetail/></ProtectedRoute>}/>
  <Route path="combos" element={<ProtectedRoute role="salon" permission="catalog.manage"><SalonCombos/></ProtectedRoute>}/>
  <Route path="promotions" element={<ProtectedRoute role="salon" permission="promotion.manage"><SalonPromotions/></ProtectedRoute>}/>
  <Route path="appointments" element={<ProtectedRoute role="salon" permission="booking.read"><NotificationDestination kind="BOOKING"><SalonAppointments/></NotificationDestination></ProtectedRoute>}/>
  <Route path="reviews" element={<ProtectedRoute role="salon" permission="branch.manage"><SalonReviews/></ProtectedRoute>}/>
  <Route path="notifications" element={<ProtectedRoute role="salon" permission="notification.self"><NotificationCenter/></ProtectedRoute>}/>
  <Route path="media" element={<ProtectedRoute role="salon" permission="media.manage"><SalonMedia/></ProtectedRoute>}/>
  <Route path="change-requests" element={<ProtectedRoute role="salon" permission="change.review"><NotificationDestination kind="CHANGE_REQUEST"><SalonAppointments initialTab="changes"/></NotificationDestination></ProtectedRoute>}/>
 </Route>
 <Route path="/admin" element={<ProtectedRoute role="admin"><PlatformShell availablePaths={['','reports','appointments','salons','users','profile','notifications','finance']}><Outlet/></PlatformShell></ProtectedRoute>}>
  <Route path="finance" element={<ProtectedRoute role="admin" permission="account.self"><AdminFinance/></ProtectedRoute>}/>
  <Route path="reports" element={<ProtectedRoute role="admin" permission="reports.admin"><AdminReports/></ProtectedRoute>}/>
  <Route path="appointments" element={<ProtectedRoute role="admin" permission="reports.admin"><AdminReports appointments/></ProtectedRoute>}/>
  <Route path="users" element={<ProtectedRoute role="admin" permission="admin.accounts"><AdminUsers/></ProtectedRoute>}/>
  <Route path="users/:userId" element={<ProtectedRoute role="admin" permission="admin.accounts"><AdminTargetRoute param="userId"><AdminUserDetail/></AdminTargetRoute></ProtectedRoute>}/>
  <Route path="salons" element={<ProtectedRoute role="admin" permission="admin.approve"><AdminSalons/></ProtectedRoute>}/>
  <Route path="businesses/:targetId" element={<ProtectedRoute role="admin" permission="admin.approve"><AdminTargetRoute param="targetId"><AdminApprovalDetailRoute kind="BUSINESS"/></AdminTargetRoute></ProtectedRoute>}/>
  <Route path="branches/:targetId" element={<ProtectedRoute role="admin" permission="admin.approve"><AdminTargetRoute param="targetId"><AdminApprovalDetailRoute kind="BRANCH"/></AdminTargetRoute></ProtectedRoute>}/>
  <Route path="notifications" element={<ProtectedRoute role="admin" permission="notification.self"><NotificationCenter/></ProtectedRoute>}/>
  <Route index element={<ProtectedRoute role="admin" permission="reports.admin"><AdminOverview/></ProtectedRoute>}/><Route path="profile" element={<ProfileSettings/>}/><Route path="*" element={<RouteError/>}/>
 </Route>
 <Route path="*" element={<PublicNotFound/>}/>
 </Routes></React.Suspense>;}
export default function App(){return <BrowserRouter future={{v7_startTransition:true}}><AuthBootstrap><AppRoutes/></AuthBootstrap><Toaster position="top-right"/></BrowserRouter>;}
