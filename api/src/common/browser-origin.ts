import type { INestApplication } from '@nestjs/common';

type Environment = Record<string, string | undefined>;
export type BrowserRequest = {
  protocol?: string;
  secure?: boolean;
  headers: Record<string, string | string[] | undefined>;
};

export function browserOrigins(env: Environment = process.env): ReadonlySet<string> {
  const raw = env.WEB_ALLOWED_ORIGINS ?? (env.NODE_ENV === 'production' ? '' : 'http://localhost:5173,http://127.0.0.1:5173');
  const origins = new Set<string>();
  for (const entry of raw.split(',').map(value => value.trim()).filter(Boolean)) {
    let url: URL;
    try { url = new URL(entry); } catch { throw new Error('Invalid WEB_ALLOWED_ORIGINS'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash || url.hostname.includes('*')) throw new Error('Invalid WEB_ALLOWED_ORIGINS');
    origins.add(url.origin);
  }
  return origins;
}

export function trustedBrowserOrigin(origin: string, request: BrowserRequest, allowed: ReadonlySet<string>): boolean {
  let url: URL;
  try { url = new URL(origin); } catch { return false; }
  if (!['http:', 'https:'].includes(url.protocol) || origin !== url.origin) return false;
  if (allowed.has(origin)) return true;
  const host = request.headers.host, protocol = request.protocol ?? (request.secure ? 'https' : 'http');
  if (typeof host !== 'string' || !['http', 'https'].includes(protocol)) return false;
  try {
    const self = new URL(protocol + '://' + host);
    return !self.username && !self.password && self.host === host.toLowerCase() && self.origin === origin;
  } catch { return false; }
}

export function configureBrowserCors(app: INestApplication, env: Environment = process.env): void {
  const allowed = browserOrigins(env);
  app.enableCors({
    origin: (origin: string | undefined, callback: (error: Error | null, allowed?: boolean) => void) => callback(null, origin === undefined || allowed.has(origin)),
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Logout-Session-Id', 'If-None-Match'],
    exposedHeaders: ['X-Request-Id', 'Content-Disposition', 'ETag'],
    maxAge: 600,
    optionsSuccessStatus: 204,
  });
}
