import { publicRequest } from './client';
import type { BookingAvailabilityInput } from '../types/bookingAvailability';
import type { PublicPricePreview } from '../types/pricePreview';
import { bookingAvailabilityInput, bookingAvailabilityProof, publicBookingAvailability } from '../utils/bookingAvailabilityContract';
import { ApiError } from '../utils/requestError';

export const bookingAvailabilityApi = Object.freeze({
  list: async (input: BookingAvailabilityInput, proof: PublicPricePreview, options: Readonly<{ signal?: AbortSignal }> = {}) => {
    const request = bookingAvailabilityInput(input), quote = bookingAvailabilityProof(request, proof), signal = options.signal;
    const current = () => { if (signal?.aborted) throw new ApiError('Yêu cầu tải giờ trống đã dừng.', 0); };
    current();
    let response: unknown;
    try { response = await publicRequest<unknown>('/bookings/available-slots', { method: 'POST', body: JSON.stringify(request), signal }); }
    catch (reason) { current(); throw reason; }
    current();
    return publicBookingAvailability(response, request, quote);
  },
});
