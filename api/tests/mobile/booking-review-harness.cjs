const { setup: base, settle } = require('./own-review-hook-harness.cjs');
exports.setup = options => {
  const s=base({ ...options, entry:'src/hooks/useBookingReview.ts', also:['src/hooks/useBookingReview.ts','src/hooks/useOwnReview.ts','src/api/client.ts','src/api/auth.ts','src/api/bookingHistory.ts','src/api/bookingCreate.ts','src/api/ownReviews.ts','src/api/ownReviewCreate.ts'] });
  s.props.id=s.booking.id;s.props.focused=true;s.props.second=false;
  const hook=s.h.modules['src/hooks/useBookingReview.ts'].useBookingReview;
  const render=()=>s.h.renderWith(()=>{const flow=hook(s.props.id,s.props.source,s.props.focused,s.props.enabled);return s.props.second?[flow,hook(s.props.id,s.props.source,true,s.props.enabled)]:flow;});
  return {...s,render,frame:()=>{const v=render();s.h.flush();return v;}};
};
exports.settle=settle;
