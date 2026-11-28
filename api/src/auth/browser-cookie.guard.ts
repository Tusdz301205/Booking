import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnsupportedMediaTypeException } from '@nestjs/common';
import { browserOrigins, BrowserRequest, trustedBrowserOrigin } from '../common/browser-origin.js';

@Injectable()
export class BrowserCookieGuard implements CanActivate {
  private readonly allowed = browserOrigins();

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<BrowserRequest>();
    const contentType = request.headers['content-type'];
    // Browser forms cannot send JSON cross-origin without CORS preflight.
    // Native BODY transport uses JSON too and does not need an Origin header.
    if (typeof contentType !== 'string' || !/^application\/json(?:\s*;|$)/i.test(contentType)) throw new UnsupportedMediaTypeException();
    const origin = request.headers.origin;
    if (origin !== undefined && (typeof origin !== 'string' || !trustedBrowserOrigin(origin, request, this.allowed))) throw new ForbiddenException();
    if (origin === undefined && request.headers['sec-fetch-site'] === 'cross-site') throw new ForbiddenException();
    return true;
  }
}
