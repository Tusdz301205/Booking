import {useEffect,useRef,useState} from 'react';
import toast from 'react-hot-toast';
import {CheckCheck,ImagePlus,MessageSquare,Send,Star,UserRound,X} from 'lucide-react';
import ReviewPhotoGallery from './ReviewPhotoGallery';
import {Button,Card,Field,Skeleton,Textarea} from '../ui';
import {customerBookingApi} from '../../api/customerBookingApi';
import {captureSessionGeneration,isSessionGenerationCurrent} from '../../utils/sessionGeneration';
import '../../styles/customer-booking-review.css';

const descriptions=['','Chưa hài lòng','Cần cải thiện','Bình thường','Hài lòng','Rất hài lòng'];
function Stars({label,value,onChange,disabled=false}) {
 return <fieldset className="bb-review-stars" disabled={disabled}><legend>{label}</legend><div>{[1,2,3,4,5].map(star=><label key={star} className={star<=value?'is-selected':''}><input type="radio" name={label} value={star} checked={value===star} onChange={()=>onChange(star)} aria-label={`${star} sao`}/><Star size={27} aria-hidden="true"/></label>)}<span aria-live="polite">{descriptions[value]||'Chọn số sao'}</span></div></fieldset>;
}
function validateState(value,id) {
 if(value?.bookingId!==id||typeof value.eligible!=='boolean'||value.review===undefined)throw Error('Chưa xác minh được quyền đánh giá lịch hẹn.');
 if(value.review&&(value.review.bookingId!==id||!Number.isInteger(value.review.rating)||value.review.rating<1||value.review.rating>5||!Array.isArray(value.review.itemRatings)))throw Error('Chưa đọc được đánh giá đã gửi.');
 return value;
}
function ReadStars({rating}) {return <span className="bb-review-saved-stars" aria-label={`${rating} trên 5 sao`}>{[1,2,3,4,5].map(star=><Star key={star} size={18} className={star<=rating?'is-selected':''} aria-hidden="true"/>)}</span>;}

export default function CustomerBookingReview({booking,autoFocus=false,onLockChange}) {
 const [photos,setPhotos]=useState([]),[uploadLabel,setUploadLabel]=useState(''),photoUrls=useRef(new Set()),uploaded=useRef(new Map()),inputRef=useRef(null);
 useEffect(()=>()=>{for(const url of photoUrls.current)URL.revokeObjectURL(url);photoUrls.current.clear();},[]);
 const [state,setState]=useState({loading:true}),[rating,setRating]=useState(0),[comment,setComment]=useState(''),[units,setUnits]=useState({}),[busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false),[revision,setRevision]=useState(0);
 const life=useRef(null),pending=useRef(false),section=useRef(null),initialScroll=useRef(false),lease=captureSessionGeneration();
 useEffect(()=>{const owner={active:true};life.current=owner;return()=>{owner.active=false;};},[]);
 const current=()=>life.current?.active&&isSessionGenerationCurrent(lease);
 useEffect(()=>{let active=true;setState({loading:true});customerBookingApi.reviewState(booking.id).then(value=>{const checked=validateState(value,booking.id);if(active&&current()){setState({value:checked});setUncertain(false);}}).catch(e=>{if(active&&current())setState({error:e.message});});return()=>{active=false;};},[booking.id,revision]);
 useEffect(()=>{onLockChange?.(busy);return()=>onLockChange?.(false);},[busy,onLockChange]);
 useEffect(()=>{if(autoFocus&&state.value&&!initialScroll.current){initialScroll.current=true;section.current?.scrollIntoView({block:'start',behavior:'smooth'});}},[autoFocus,Boolean(state.value)]);
 const saved=state.value?.review,editable=!!state.value?.eligible&&!saved&&!busy&&!uncertain;
 const update=(id,patch)=>{if(editable){setUnits(previous=>({...previous,[id]:{...previous[id],...patch}}));setError('');}};
 function selectPhotos(event){
  const files=[...event.target.files];event.target.value='';if(!editable)return;
  if(photos.length+files.length>5){setError('Bạn có thể đính kèm tối đa 5 ảnh.');return;}
  if(files.some(file=>!['image/jpeg','image/png','image/webp'].includes(file.type)||!file.size||file.size>8*1024*1024)){setError('Chọn ảnh JPG, PNG hoặc WebP, tối đa 8 MB mỗi ảnh.');return;}
  const selected=files.map(file=>{const url=URL.createObjectURL(file);photoUrls.current.add(url);return{key:crypto.randomUUID(),file,url};});setPhotos(previous=>[...previous,...selected]);setError('');
 }
 async function submit(event) {
  event.preventDefault();if(pending.current||!editable||!current())return;
  if(!rating){setError('Bạn hãy chọn số sao đánh giá chung cho cơ sở.');return;}
  const itemRatings=booking.items.filter(item=>units[item.id]?.rating).map(item=>({bookingServiceId:item.id,rating:units[item.id].rating,...(units[item.id].comment?.trim()?{comment:units[item.id].comment.normalize('NFC').trim()}:{} )}));
  if(booking.items.some(item=>units[item.id]?.comment?.trim()&&!units[item.id]?.rating)){setError('Hãy chọn số sao cho dịch vụ có bình luận, hoặc xóa bình luận đó.');return;}
  if(itemRatings.length>100){setError('Mỗi đánh giá có tối đa 100 lượt dịch vụ.');return;}
  pending.current=true;setBusy(true);setError('');
  try {
   const photoIds=[];
   for(const [index,photo]of photos.entries()){
    if(!current())return;setUploadLabel(`Đang tải ảnh ${index+1}/${photos.length}…`);
    let value=uploaded.current.get(photo.key);if(!value){value=await customerBookingApi.uploadReviewPhoto(booking.id,photo.file);if(!value?.id||!value?.mediaId)throw Error('Chưa xác minh được ảnh vừa tải.');uploaded.current.set(photo.key,value);}photoIds.push(value.id);
   }
   if(!current())return;setUploadLabel('Đang gửi đánh giá…');
   const result=await customerBookingApi.createReview({bookingId:booking.id,rating,...(comment.trim()?{comment:comment.normalize('NFC').trim()}:{}),itemRatings,...(photoIds.length?{photoIds}:{})});
   const checked=validateState({bookingId:booking.id,eligible:false,review:result},booking.id);
   if(current()){setState({value:checked});toast.success('Đã gửi đánh giá thành công. Cảm ơn bạn đã chia sẻ!');}
  }catch(problem){
   if(!current())return;
   // A failed acknowledgement may still have committed. Reconcile by GET only;
   // never automatically resend a review or show a second editable review form.
   setUncertain(true);
   try {const checked=validateState(await customerBookingApi.reviewState(booking.id),booking.id);if(current()){setState({value:checked});setUncertain(false);if(checked.review)toast.success('Đã gửi đánh giá thành công. Cảm ơn bạn đã chia sẻ!');else setError(problem.message||'Chưa gửi được đánh giá. Bạn có thể thử lại.');}}
   catch {if(current())setError('Chưa xác minh được đánh giá đã lưu hay chưa. Hãy kiểm tra lại trước khi gửi tiếp.');}
  }finally{pending.current=false;if(current()){setBusy(false);setUploadLabel('');}}
 }
 return <Card className="bb-customer-review" as="section"><div ref={section} className="bb-customer-review__heading"><span><MessageSquare size={22} aria-hidden="true"/></span><div><h2>{saved?'Đánh giá của bạn':'Chia sẻ trải nghiệm của bạn'}</h2><p>{saved?'Cảm ơn bạn đã chia sẻ về lần chăm sóc này.':'Đánh giá cơ sở và từng dịch vụ, nhân viên đã phục vụ bạn.'}</p></div>{saved&&<CheckCheck size={21} className="bb-customer-review__saved-icon" aria-hidden="true"/>}</div>
  {state.loading?<Skeleton rows={4}/>:state.error?<div role="alert" className="bb-customer-review__message"><p>{state.error}</p><Button variant="secondary" onClick={()=>setRevision(n=>n+1)}>Tải lại phần đánh giá</Button></div>:saved?<div className="bb-customer-review__saved"><h3>Đánh giá chung về cơ sở</h3><ReadStars rating={saved.rating}/>{saved.comment&&<p>{saved.comment}</p>}<ReviewPhotoGallery photos={saved.photos}/><div className="bb-customer-review__saved-units">{saved.itemRatings.map(item=>{const unit=booking.items.find(unit=>unit.id===item.bookingServiceId);return <article key={item.bookingServiceId}><h3>{unit?.serviceNameSnapshot||item.bookingService?.serviceNameSnapshot||'Dịch vụ đã sử dụng'}</h3>{unit?.variantNameSnapshot&&<small>{unit.variantNameSnapshot}</small>}<small><UserRound size={13} aria-hidden="true"/>{unit?.staff?.name||'Nhân viên thực hiện dịch vụ'}</small><ReadStars rating={item.rating}/>{item.comment&&<p>{item.comment}</p>}</article>;})}</div><p className="bb-customer-review__receipt" role="status"><CheckCheck size={15} aria-hidden="true"/>Đánh giá đã được ghi nhận</p></div>:!state.value?.eligible?<p className="bb-customer-review__message">Lịch hẹn này hiện chưa thể gửi đánh giá.</p>:<form onSubmit={submit}>
   <div className="bb-customer-review__overall"><Stars label="Đánh giá chung về cơ sở" value={rating} onChange={value=>{if(editable){setRating(value);setError('');}}} disabled={!editable}/><Field label="Bình luận về cơ sở (không bắt buộc)"><Textarea rows={3} maxLength={4000} placeholder="Không gian, sự đón tiếp và trải nghiệm của bạn…" value={comment} disabled={!editable} onChange={e=>{if(editable)setComment(e.target.value);}}/></Field></div>
   <div className="bb-review-photo-picker"><div><h3>Ảnh trải nghiệm <span>(không bắt buộc)</span></h3><p>Chia sẻ tối đa 5 ảnh JPG, PNG hoặc WebP · 8 MB/ảnh.</p></div><input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden disabled={!editable} onChange={selectPhotos} aria-label="Chọn ảnh trải nghiệm"/><div className="bb-review-photo-picker__grid">{photos.map((photo,index)=><div key={photo.key}><img src={photo.url} alt={`Ảnh đã chọn ${index+1}`}/><button type="button" aria-label={`Xóa ảnh ${index+1}`} disabled={!editable} onClick={()=>{if(!editable)return;URL.revokeObjectURL(photo.url);photoUrls.current.delete(photo.url);setPhotos(previous=>previous.filter(item=>item.key!==photo.key));}}><X size={14} aria-hidden="true"/></button></div>)}{photos.length<5&&<button type="button" disabled={!editable} onClick={()=>inputRef.current?.click()}><ImagePlus size={23} aria-hidden="true"/><span>Thêm ảnh</span></button>}</div><small>Ảnh được hiển thị cùng đánh giá. Chỉ chia sẻ ảnh bạn có quyền sử dụng và tránh thông tin riêng tư của người khác.</small>{uploadLabel&&<p role="status">{uploadLabel}</p>}</div>
   <div className="bb-customer-review__units"><h3>Dịch vụ & nhân viên</h3><p>Số sao và bình luận gắn với từng lượt dịch vụ và nhân viên thực hiện. Bạn có thể bỏ qua lượt chưa muốn đánh giá.</p>{booking.items.map((item,index)=><article key={item.id}><div className="bb-customer-review__unit-title"><span>{String(index+1).padStart(2,'0')}</span><div><h4>{item.serviceNameSnapshot}</h4>{item.variantNameSnapshot&&<p>{item.variantNameSnapshot}</p>}<small><UserRound size={13} aria-hidden="true"/>{item.staff?.name||'Nhân viên thực hiện dịch vụ'}</small></div></div><Stars label={`Đánh giá dịch vụ ${index+1}: ${item.serviceNameSnapshot}`} value={units[item.id]?.rating||0} disabled={!editable} onChange={value=>update(item.id,{rating:value})}/>{!!units[item.id]?.rating&&<button className="bb-customer-review__skip" type="button" disabled={!editable} onClick={()=>update(item.id,{rating:0,comment:''})}>Bỏ đánh giá lượt này</button>}<Field label={`Bình luận dịch vụ ${index+1} và nhân viên (không bắt buộc)`}><Textarea rows={2} maxLength={4000} placeholder="Chất lượng dịch vụ, tay nghề và sự tận tâm…" value={units[item.id]?.comment||''} disabled={!editable} onChange={e=>update(item.id,{comment:e.target.value})}/></Field></article>)}</div>
   {error&&<p className="bb-customer-review__error" role="alert">{error}</p>}
   <footer><p>Đánh giá được gửi một lần cho lịch hẹn đã hoàn thành.</p>{uncertain?<Button variant="secondary" disabled={busy} onClick={()=>setRevision(n=>n+1)}>Kiểm tra đánh giá đã gửi</Button>:<Button type="submit" loading={busy} disabled={!editable||!rating}><Send size={16} aria-hidden="true"/>Gửi đánh giá</Button>}</footer>
  </form>}
 </Card>;
}
