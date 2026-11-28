import {useOwnerResource} from './useOwnerResource';

export function useMediaResource({targetKind, targetId, businessId, branchId, mediaId, purpose, photoId, read, resourceKey = '', ...options}) {
  const bound = targetKind === undefined && targetId === undefined || targetKind === 'business' && targetId === businessId && !branchId || targetKind === 'branch' && targetId === branchId && Boolean(branchId) || ['service','combo','staff'].includes(targetKind) && Boolean(targetId && branchId);
  const permittedPurpose = purpose === undefined || ['PROMOTIONAL','RESULT','CONSENT_PROOF'].includes(purpose);
  return useOwnerResource({...options, businessId:bound && permittedPurpose && (!photoId || targetKind === 'service') ? businessId : null, branchId,
    serviceId:targetKind === 'service' ? targetId : undefined, comboId:targetKind === 'combo' ? targetId : undefined, staffId:targetKind === 'staff' ? targetId : undefined,
    mediaId, mediaPurpose:purpose, photoId, permission:'media.manage', resourceKey:JSON.stringify([targetKind,targetId,resourceKey]),
    read:(booking,_change,verified) => read({...verified,booking})});
}
