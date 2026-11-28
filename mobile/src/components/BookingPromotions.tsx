import React,{useEffect,useMemo,useRef,useState} from 'react';
import {ActivityIndicator,StyleSheet,Text,TextInput,TouchableOpacity,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {promotionsApi} from '../api/promotions';
import {useDiscoveryResource} from '../hooks/useDiscoveryResource';
import type {useBookingFlow} from '../hooks/useBookingFlow';
import type {PublicCatalogDetail} from '../types/catalogDetail';
import {appliedBookingPromotions, automaticOfferMatches, quoteContainsOffer} from '../utils/bookingPromotions';
import {formatCatalogPrice} from '../utils/catalogPrice';
import {colors,layout,radius,space,type} from '../theme';

export default function BookingPromotions({flow}:{flow:ReturnType<typeof useBookingFlow>}){
  const scope=JSON.stringify([flow.primary?.branch.id,flow.session?.user.id,flow.session?.sessionId]);
  const [draft,setDraft]=useState({scope,code:flow.form.promotionCode,search:''}),[open,setOpen]=useState(false),[query,setQuery]=useState({scope,search:'',page:1});
  const currentDraft=draft.scope===scope?draft:{scope,code:'',search:''},currentQuery=query.scope===scope?query:{scope,search:'',page:1};
  const owner=useRef<object|null>(null),binding=useMemo(()=>({}),[flow,draft,query]);owner.current=binding;
  const editable=()=>owner.current===binding&&flow.visible&&!flow.locked;
  useEffect(()=>{setDraft(s=>s.scope===scope?{...s,code:flow.form.promotionCode}:{scope,code:flow.form.promotionCode,search:''});},[scope,flow.form.promotionCode]);
  const proof=useMemo<PublicCatalogDetail|undefined>(()=>{
    const primary=flow.activePrimary;if(!primary)return undefined;
    if(primary.kind==='combo')return {kind:'combo',combo:primary.combo,branch:primary.branch,business:primary.business};
    return primary.services.length===1?{kind:'service',service:primary.services[0],branch:primary.branch,business:primary.business}:{kind:'branch',branch:primary.branch,business:primary.business};
  },[flow.activePrimary]);
  const loader=useMemo(()=>async(options:Readonly<{signal:AbortSignal}>)=>{
    if(!proof)throw Error('Chưa có cơ sở.');return promotionsApi.findForBooking(proof,{page:currentQuery.page,search:currentQuery.search||undefined},options);
  },[proof,currentQuery.page,currentQuery.search]);
  const list=useDiscoveryResource(loader,open&&flow.visible&&Boolean(proof)&&!flow.locked);
  const applied = appliedBookingPromotions(flow.quote), refreshedOffers = useRef<string | null>(null);
  useEffect(() => {
    if (!editable() || !open || !list.data || !list.isCurrent(list.data) || !flow.quote || flow.billUpdating) return;
    const automatic = list.data.items.filter(offer => automaticOfferMatches(offer, flow.quote!));
    if (!automatic.length || automatic.every(offer => quoteContainsOffer(offer, flow.quote!))) return;
    const key = JSON.stringify([scope, flow.recipe, flow.form.date, list.data.serverNow, automatic]);
    if (refreshedOffers.current !== key && flow.refreshPromotions()) refreshedOffers.current = key;
  }, [flow, open, list.data, list.isCurrent, scope]);
  const change=(field:'code'|'search',value:string)=>{if(editable())setDraft({...currentDraft,[field]:field==='code'?value.toUpperCase():value});};
  const find=()=>{if(editable())setQuery({scope,search:currentDraft.search.trim(),page:1});};
  return <View style={styles.card}>
    <View style={styles.row}><Ionicons name="ticket-outline" size={21} color={colors.primary}/><Text accessibilityRole="header" style={styles.title}>Ưu đãi cho lịch hẹn</Text></View>
    <Text style={styles.hint}>Ưu đãi tự động phù hợp được tính ngay vào giá. Bạn vẫn có thể nhập mã để hệ thống chọn giá tốt hơn, không cộng dồn.</Text>
    {flow.billUpdating ? <Text accessibilityLiveRegion="polite" style={styles.hint}>Đang kiểm tra ưu đãi và cập nhật giá…</Text> : applied.length ? <View style={styles.applied} accessibilityLiveRegion="polite"><Ionicons name="checkmark-circle" size={21} color={colors.success}/><View style={styles.flex}><Text style={styles.label}>Đã áp dụng vào tổng tạm tính</Text>{applied.map(program => <Text key={program.id} style={styles.hint}>{program.name}</Text>)}</View></View> : flow.quote ? <Text style={styles.hint}>Hệ thống đã kiểm tra giá. Chưa có ưu đãi giảm thêm cho lựa chọn này.</Text> : null}
    <Text style={styles.label}>Mã ưu đãi</Text><View style={styles.row}><TextInput accessibilityLabel="Mã ưu đãi" autoCapitalize="characters" autoCorrect={false} maxLength={32} placeholder="Ví dụ: GLOW20" style={[styles.input,styles.flex]} value={currentDraft.code} editable={!flow.locked} onChangeText={value=>change('code',value)} onSubmitEditing={()=>{if(editable())void flow.applyPromotion(currentDraft.code);}}/><TouchableOpacity accessibilityRole="button" accessibilityLabel="Áp dụng mã ưu đãi" disabled={flow.locked||!currentDraft.code.trim()} style={styles.button} onPress={()=>{if(editable())void flow.applyPromotion(currentDraft.code);}}><Text style={styles.action}>Áp dụng</Text></TouchableOpacity></View>
    {flow.form.promotionCode?<View style={styles.applied}><Text style={styles.label}>Đã chọn: {flow.form.promotionCode}</Text><TouchableOpacity accessibilityRole="button" accessibilityLabel="Bỏ mã ưu đãi" disabled={flow.locked} onPress={()=>{if(editable())void flow.applyPromotion('');}} style={styles.button}><Text style={styles.action}>Bỏ mã</Text></TouchableOpacity></View>:null}
    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Tìm ưu đãi của cơ sở" accessibilityState={{expanded:open,disabled:flow.locked}} disabled={flow.locked} style={styles.button} onPress={()=>{if(editable())setOpen(value=>!value);}}><Text style={styles.action}>{open?'Ẩn ưu đãi':'Tìm ưu đãi của cơ sở'}</Text></TouchableOpacity>
    {open?<View style={styles.catalog}>
      <View style={styles.row}><TextInput accessibilityLabel="Tìm tên hoặc mã ưu đãi" placeholder="Tên hoặc mã ưu đãi" maxLength={160} style={[styles.input,styles.flex]} value={currentDraft.search} editable={!flow.locked} onChangeText={value=>change('search',value)} onSubmitEditing={find}/><TouchableOpacity accessibilityRole="button" accessibilityLabel="Tìm ưu đãi" disabled={flow.locked||list.loading} style={styles.button} onPress={find}><Text style={styles.action}>Tìm</Text></TouchableOpacity></View>
      <View style={styles.results}>{list.loading?<View accessibilityLiveRegion="polite" style={styles.row}><ActivityIndicator color={colors.primary}/><Text style={styles.hint}>Đang tìm ưu đãi…</Text></View>:list.error?<><Text style={styles.error}>{list.error.message}</Text><TouchableOpacity accessibilityRole="button" accessibilityLabel="Thử lại ưu đãi" disabled={flow.locked} onPress={()=>{if(editable())void list.reload();}} style={styles.button}><Text style={styles.action}>Thử lại</Text></TouchableOpacity></>:!list.data?.items.length?<Text style={styles.hint}>Chưa có ưu đãi phù hợp.</Text>:list.data.items.map(offer=><View key={offer.id} style={styles.offer}><View style={styles.flex}><Text style={styles.label}>{offer.name}</Text><Text style={styles.hint}>Giảm {offer.type==='PERCENT'?Number(offer.value)+'%':formatCatalogPrice(offer.value)}</Text>{offer.code?<Text style={styles.action}>{offer.code}</Text>:null}<Text style={styles.hint}>Đến {new Date(offer.endsAt).toLocaleDateString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</Text></View>{offer.autoApply?<Text style={[styles.offerStatus,flow.quote&&quoteContainsOffer(offer,flow.quote)?styles.offerApplied:styles.hint]}>{flow.billUpdating?'Đang kiểm tra…':!flow.quote?'Chưa kiểm tra được':quoteContainsOffer(offer,flow.quote)?'Đã áp dụng':!automaticOfferMatches(offer,flow.quote)?'Không áp dụng lựa chọn này':'Không giảm thêm'}</Text>:offer.code?<TouchableOpacity accessibilityRole="button" accessibilityLabel={'Dùng mã '+offer.code} disabled={flow.locked||offer.code===flow.form.promotionCode} style={styles.button} onPress={()=>{if(editable()&&list.isCurrent(list.data))void flow.applyPromotion(offer.code!);}}><Text style={styles.action}>{offer.code===flow.form.promotionCode?'Đã chọn':'Dùng mã'}</Text></TouchableOpacity>:<Text style={styles.hint}>Chưa có mã</Text>}</View>)}</View>
      {list.data&&list.data.total>6?<View style={styles.row}><TouchableOpacity accessibilityRole="button" accessibilityLabel="Trang ưu đãi trước" disabled={flow.locked||currentQuery.page<=1} style={styles.button} onPress={()=>{if(editable())setQuery({...currentQuery,page:currentQuery.page-1});}}><Text style={styles.action}>Trước</Text></TouchableOpacity><Text style={styles.hint}>Trang {currentQuery.page} / {Math.ceil(list.data.total/6)}</Text><TouchableOpacity accessibilityRole="button" accessibilityLabel="Trang ưu đãi sau" disabled={flow.locked||currentQuery.page*6>=list.data.total} style={styles.button} onPress={()=>{if(editable())setQuery({...currentQuery,page:currentQuery.page+1});}}><Text style={styles.action}>Sau</Text></TouchableOpacity></View>:null}
      <Text style={styles.hint}>Điều kiện được kiểm tra theo dịch vụ, chi nhánh và thời điểm gửi. Mã hợp lệ có thể không giảm thêm nếu ưu đãi tự động tốt hơn.</Text>
    </View>:null}
  </View>;
}
const styles=StyleSheet.create({card:{padding:space.lg,gap:space.sm,borderWidth:1,borderColor:colors.border,borderRadius:radius.lg,backgroundColor:colors.surface,marginBottom:space.lg},row:{flexDirection:'row',alignItems:'center',gap:space.sm},flex:{flex:1,minWidth:0},title:{...type.secondaryStrong,color:colors.heading},label:{...type.secondaryStrong,color:colors.heading,flexShrink:1},hint:{...type.secondary},input:{minHeight:layout.inputMinHeight,...type.body,paddingHorizontal:space.md,borderWidth:1,borderColor:colors.borderStrong,borderRadius:radius.md,color:colors.heading},button:{minHeight:layout.touch,paddingHorizontal:space.sm,alignItems:'center',justifyContent:'center'},action:{...type.secondaryStrong,color:colors.primary},applied:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',padding:space.sm,borderRadius:radius.md,backgroundColor:colors.primarySoft},catalog:{gap:space.sm,borderTopWidth:1,borderTopColor:colors.border,paddingTop:space.md},results:{minHeight:110,gap:space.sm},offer:{flexDirection:'row',alignItems:'center',gap:space.sm,padding:space.md,borderWidth:1,borderColor:colors.border,borderRadius:radius.md},offerStatus:{...type.secondaryStrong,maxWidth:100,textAlign:'right'},offerApplied:{color:colors.success},error:{...type.secondary,color:colors.error}});
