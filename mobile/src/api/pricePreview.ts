import { publicRequest } from './client';
import type { PricePreviewInput } from '../types/pricePreview';
import { pricePreviewInput, publicPricePreview } from '../utils/pricePreviewContract';

export const pricePreviewApi = Object.freeze({
  preview: async (input: PricePreviewInput, options: Readonly<{ signal?: AbortSignal }> = {}) => {
    const request = pricePreviewInput(input);
    return publicPricePreview(await publicRequest<unknown>('/bookings/preview-price', { method: 'POST', body: JSON.stringify(request), signal: options.signal }), request);
  },
});
