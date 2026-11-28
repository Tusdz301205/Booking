import { randomUUID } from 'expo-crypto';
import type { ChatParams } from './customerTypes';

// Each explicit entry must reopen even when booking/conversation IDs match
// a previous visit whose local chat selection has since been cleared.
export function chatIntent(params: Omit<ChatParams, 'intentId'> = {}): ChatParams {
  return { ...params, intentId: randomUUID() };
}
