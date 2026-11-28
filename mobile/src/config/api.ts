import { Platform } from 'react-native';

export function apiBaseUrl(raw: string | undefined, development: boolean, os: string): string {
  const fallback = os === 'android' ? 'http://10.0.2.2:3000/api/v1' : 'http://localhost:3000/api/v1';
  if (!raw?.trim() && !development) throw new Error('A production HTTPS API URL is required');
  const url = new URL(raw?.trim() || fallback);
  if (url.username || url.password || url.search || url.hash || !['http:', 'https:'].includes(url.protocol)) throw new Error('Invalid API URL');
  if (!development && url.protocol !== 'https:') throw new Error('Production API must use HTTPS');
  if (url.pathname.replace(/\/$/, '') !== '/api/v1') throw new Error('API URL must end with /api/v1');
  return url.href.replace(/\/$/, '');
}

export const API_BASE_URL = apiBaseUrl(process.env.EXPO_PUBLIC_API_URL, typeof __DEV__ !== 'undefined' && __DEV__, Platform.OS);
