import type { NextFunction, Request, Response } from 'express';

import { environment } from '../config/environment';

export function httpsRedirectMiddleware(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  if (!environment.requireTls || request.secure) {
    next();
    return;
  }

  const target = new URL(request.originalUrl, environment.publicBaseUrl);
  response.redirect(308, target.toString());
}
