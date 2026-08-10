import type { Request, Response } from 'express';

import { environment } from '../src/config/environment';
import { httpsRedirectMiddleware } from '../src/security/https-redirect.middleware';

describe('httpsRedirectMiddleware', () => {
  const originalRequireTls = environment.requireTls;
  const originalPublicBaseUrl = environment.publicBaseUrl;

  afterEach(() => {
    environment.requireTls = originalRequireTls;
    environment.publicBaseUrl = originalPublicBaseUrl;
  });

  it('passes through when TLS is disabled or Express marks the request secure', () => {
    const next = jest.fn();
    environment.requireTls = false;
    httpsRedirectMiddleware({ secure: false } as Request, {} as Response, next);
    environment.requireTls = true;
    environment.publicBaseUrl = 'https://api.solis.example';
    httpsRedirectMiddleware({ secure: true } as Request, {} as Response, next);
    expect(next).toHaveBeenCalledTimes(2);
  });

  it('redirects to configured origin rather than an attacker-controlled host', () => {
    environment.requireTls = true;
    environment.publicBaseUrl = 'https://api.solis.example';
    const redirect = jest.fn();

    httpsRedirectMiddleware(
      {
        headers: { host: 'attacker.example' },
        originalUrl: '/v1/users/me?view=full',
        secure: false,
      } as unknown as Request,
      { redirect } as unknown as Response,
      jest.fn(),
    );

    expect(redirect).toHaveBeenCalledWith(308, 'https://api.solis.example/v1/users/me?view=full');
  });
});
