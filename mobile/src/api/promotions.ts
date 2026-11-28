import { publicRequest, withQuery } from './client';
import type { PublicCatalogDetail } from '../types/catalogDetail';
import type { PublicPromotionQuery } from '../types/promotions';
import { catalogQuery } from '../utils/catalogContract';
import { publicPromotionPage, publicPromotionScope } from '../utils/publicPromotionContract';

export const promotionsApi = Object.freeze({
  findForBooking: async (primary: PublicCatalogDetail, input: Readonly<{page?:number;search?:string}> = {}, options: Readonly<{signal?:AbortSignal}> = {}) => {
    const scope = publicPromotionScope(primary), query = catalogQuery({...input,limit:6},[],160,false,true);
    return publicPromotionPage(await publicRequest<unknown>(withQuery(`/promotions/${scope.kind}/${scope.id}`, {...query,includeCodes:true}), {signal:options.signal}),query,scope,true);
  },
  list: async (primary: PublicCatalogDetail, input: PublicPromotionQuery = {}, options: Readonly<{ signal?: AbortSignal }> = {}) => {
    const scope = publicPromotionScope(primary), query = catalogQuery(input, [], 120, false, false);
    return publicPromotionPage(await publicRequest<unknown>(withQuery(`/promotions/${scope.kind}/${scope.id}`, query), { signal: options.signal }), query, scope);
  },
});
