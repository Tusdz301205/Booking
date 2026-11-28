import {DepositPreview} from './BookingDeposit';
import React from 'react';
import {StyleSheet,Text,View} from 'react-native';
import type {useBookingFlow} from '../hooks/useBookingFlow';
import {formatCatalogPrice} from '../utils/catalogPrice';
import {colors,radius,space,type} from '../theme';

export default function BookingBill({flow}:{flow:ReturnType<typeof useBookingFlow>}){
  const quote=flow.quote,programs=[...new Set(quote?.items.map(item=>item.promotionNameSnapshot).filter(Boolean)??[])];
  return <View style={styles.card} accessibilityLabel="Tóm tắt chi phí lịch hẹn"><DepositPreview deposit={flow.quote?.walletDeposit||flow.quote?.deposit} count={flow.recurrencePreview?.occurrenceCount||1}/>
    <Text accessibilityRole="header" style={styles.title}>Tóm tắt chi phí {flow.recurring?'mỗi lần hẹn':''}</Text>
    <View style={styles.row}><Text style={styles.label}>Giá trước ưu đãi</Text><Text style={styles.value}>{quote?formatCatalogPrice(quote.totalOriginalAmount):'—'}</Text></View>
    <View style={styles.row}><Text style={styles.label}>Ưu đãi áp dụng</Text><Text style={styles.value}>{quote?`${Number(quote.totalDiscountAmount)>0?'−':''}${formatCatalogPrice(quote.totalDiscountAmount)}`:'—'}</Text></View>
    <View style={[styles.row,styles.total]}><Text style={styles.title}>Tổng tạm tính</Text><Text style={styles.amount}>{quote?formatCatalogPrice(quote.totalEstimatedAmount):'—'}</Text></View>
    <Text style={styles.label}>Thời lượng: {quote?quote.durationMinutes+' phút':'Đang tính'}</Text>
    {programs.length?<Text style={styles.label}>Khuyến mãi trong giá dự kiến: {programs.join('; ')}</Text>:null}
    {flow.form.promotionCode?<Text style={styles.label}>Mã đã chọn: {flow.form.promotionCode}</Text>:null}
    <Text accessibilityLiveRegion="polite" style={styles.status}>{flow.billUpdating?'Đang cập nhật giá… Chờ kiểm tra xong trước khi xác nhận.':flow.price.error?.message||flow.recurrence.error?.message||'Giá và giờ trống sẽ được kiểm tra lại khi gửi.'}</Text>
    {flow.primary?.kind==='combo'?<Text style={styles.label}>Mức giảm có thể gồm phần tiết kiệm của combo.</Text>:null}
  </View>;
}
const styles=StyleSheet.create({card:{padding:space.lg,gap:space.sm,borderRadius:radius.lg,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface,minHeight:230,marginBottom:space.lg},title:{...type.secondaryStrong,color:colors.heading},row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:space.md},label:{...type.secondary,flexShrink:1},value:{...type.secondaryStrong,color:colors.heading},total:{padding:space.md,backgroundColor:colors.primarySoft,borderRadius:radius.md},amount:{...type.secondaryStrong,color:colors.primary},status:{...type.secondary,minHeight:40}});
