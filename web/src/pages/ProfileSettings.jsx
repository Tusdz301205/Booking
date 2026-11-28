import React,{useEffect,useRef,useState} from 'react';
import toast from 'react-hot-toast';
import {Save,UserRound} from 'lucide-react';
import {usersApi} from '../api/apiClient.js';
import {Button,Card,ErrorState,Field,Input,Page,PageHeader,Skeleton} from '../components/ui';
import {useAuthStore} from '../store/authStore.js';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../utils/sessionGeneration.js';
import {birthDateError,currentBirthDateDay} from '../utils/profileBirthDate.js';
import '../styles/profile-settings.css';
const initialForm={fullName:'',phone:'',address:'',dateOfBirth:''};
export default function ProfileSettings(){
  const userId=useAuthStore(s=>s.user?.id),sessionId=useAuthStore(s=>s.user?.sessionId);
  const [form,setForm]=useState(initialForm),[state,setState]=useState({loading:true,error:'',userId:null,sessionId:null}),[saving,setSaving]=useState(false),[dobError,setDobError]=useState(''),lifecycle=useRef({active:false,sequence:0});
  const current=(lease,life)=>{const user=useAuthStore.getState().user;return lifecycle.current===life&&life.active&&isSessionGenerationCurrent(lease)&&user?.id===userId&&user?.sessionId===sessionId;};
  const load=async()=>{
    const life=lifecycle.current,lease=captureSessionGeneration();if(!current(lease,life))return;const sequence=++life.sequence;setState({loading:true,error:'',userId,sessionId});
    try{const profile=await usersApi.getMe();if(!current(lease,life)||sequence!==life.sequence)return;setForm({fullName:profile.fullName||'',phone:profile.phone||'',address:profile.address||'',dateOfBirth:profile.dateOfBirth||''});setState({loading:false,error:'',userId,sessionId});}
    catch(error){if(current(lease,life)&&sequence===life.sequence)setState({loading:false,error:error.message,userId,sessionId});}
  };
  useEffect(()=>{const currentLifecycle={active:true,sequence:0};lifecycle.current=currentLifecycle;setForm(initialForm);setSaving(false);setDobError('');void load();return()=>{currentLifecycle.active=false;};},[userId,sessionId]);
  const update=key=>event=>setForm(value=>({...value,[key]:event.target.value}));
  const save=async event=>{
    event.preventDefault();const life=lifecycle.current,lease=captureSessionGeneration();if(saving||!current(lease,life))return;
    const dateError=birthDateError(form.dateOfBirth);setDobError(dateError);if(dateError)return;
    setSaving(true);
    try{const profile=await usersApi.updateMe({fullName:form.fullName.trim(),phone:form.phone.trim()||null,address:form.address.trim()||null,dateOfBirth:form.dateOfBirth||null});if(!current(lease,life))return;setForm({fullName:profile.fullName||'',phone:profile.phone||'',address:profile.address||'',dateOfBirth:profile.dateOfBirth||''});toast.success('Đã cập nhật hồ sơ');}
    catch(error){if(current(lease,life))toast.error(error.message);}
    finally{if(current(lease,life))setSaving(false);}
  };
  const loading=state.loading||state.userId!==userId||state.sessionId!==sessionId;
  return <Page className="bb-profile-settings">
    <PageHeader eyebrow="Tài khoản" title="Hồ sơ cá nhân" description="Cập nhật thông tin cá nhân để thuận tiện hơn khi đặt lịch và liên hệ."/>
    {loading?<Card className="p-6"><Skeleton rows={4}/></Card>:state.error?<Card className="p-6"><ErrorState message={state.error} onRetry={load}/></Card>:<Card className="bb-profile-card overflow-hidden">
      <div className="bb-profile-card__heading"><span className="bb-profile-card__icon"><UserRound size={22} aria-hidden="true"/></span><div><h2>Thông tin cơ bản</h2><p>Thông tin của bạn cho những lần hẹn sắp tới.</p></div></div>
      <form onSubmit={save} className="bb-profile-form">
        <Field label="Họ và tên" required className="bb-profile-form__wide"><Input autoComplete="name" placeholder="Nhập họ và tên" required minLength={2} maxLength={120} value={form.fullName} onChange={update('fullName')}/></Field>
        <Field label="Số điện thoại"><Input type="tel" inputMode="tel" autoComplete="tel" placeholder="Nhập số điện thoại" value={form.phone} onChange={update('phone')}/></Field>
        <Field label="Ngày sinh" error={dobError}><Input type="date" max={currentBirthDateDay()} aria-invalid={Boolean(dobError)} value={form.dateOfBirth} onChange={event=>{setDobError(birthDateError(event.target.value));update('dateOfBirth')(event);}}/></Field>
        <Field label="Địa chỉ" className="bb-profile-form__wide"><Input autoComplete="street-address" placeholder="Số nhà, tên đường, phường/xã, tỉnh/thành phố" maxLength={500} value={form.address} onChange={update('address')}/></Field>
        <div className="bb-profile-form__footer"><p>Các trường có dấu <span>*</span> là bắt buộc.</p><Button type="submit" loading={saving}><Save size={16} aria-hidden="true"/>Lưu thay đổi</Button></div>
      </form>
    </Card>}
  </Page>;
}
