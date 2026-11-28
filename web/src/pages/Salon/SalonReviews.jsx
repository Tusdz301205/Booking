import React from 'react';
import {useAuthStore} from '../../store/authStore';
import {roleAt} from '../../utils/authScope';
import BranchWorkspace from '../../components/layout/BranchWorkspace';
import ReviewList from '../../components/reviews/ReviewList';
import {EmptyState, Page} from '../../components/ui';

// ReviewList renders the page header itself: its period selector sits next to the title and scopes the whole page.
export function ReviewWorkspace({businessId}) {
  return <BranchWorkspace businessId={businessId} permission="branch.manage" title="Đánh giá khách hàng" eyebrow="Chất lượng dịch vụ">{branch=><ReviewList businessId={businessId} branchId={branch.id}/>}</BranchWorkspace>;
}
export default function SalonReviews() {
  const user=useAuthStore(s=>s.user),revision=useAuthStore(s=>s.contextRevision??0),businessId=useAuthStore(s=>s.activeContext().tenantId);if(!businessId||!roleAt(user,'BUSINESS_OWNER',businessId)||!useAuthStore.getState().can('branch.manage',{businessId}))return <Page><EmptyState title="Chọn doanh nghiệp thuộc quyền Chủ doanh nghiệp để xem đánh giá"/></Page>;
  return <ReviewWorkspace key={JSON.stringify([user?.id,user?.sessionId,revision,businessId])} businessId={businessId}/>;
}
