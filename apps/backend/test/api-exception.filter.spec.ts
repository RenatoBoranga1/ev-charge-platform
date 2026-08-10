import { type ArgumentsHost, BadRequestException, HttpException } from '@nestjs/common';

import { ApiExceptionFilter } from '../src/common/api-exception.filter';
import { SafeLogger } from '../src/common/safe-logger';

describe('ApiExceptionFilter', () => {
  afterEach(() => jest.restoreAllMocks());

  function harness() {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const request: {
      correlationId?: string;
      method: string;
      originalUrl: string;
      path: string;
    } = {
      correlationId: 'correlation-1',
      method: 'POST',
      originalUrl: '/v1/payments',
      path: '/v1/payments',
    };
    const host = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => ({ status }),
      }),
    } as ArgumentsHost;
    return { host, json, request, status };
  }

  it('returns a safe response and structured error metadata for unexpected errors', () => {
    const event = jest.spyOn(SafeLogger.prototype, 'event').mockImplementation(() => undefined);
    const { host, json, status } = harness();
    new ApiExceptionFilter().catch(new Error('token=private-provider-token'), host);

    expect(event).toHaveBeenCalledWith(
      'error',
      'http.request.unhandled',
      expect.objectContaining({ method: 'POST', path: '/v1/payments', statusCode: 500 }),
    );
    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'HTTP_500',
        correlationId: 'correlation-1',
        statusCode: 500,
      }),
    );
    expect(JSON.stringify(json.mock.calls)).not.toContain('private-provider-token');
  });

  it('preserves controlled client errors without logging an internal failure', () => {
    const event = jest.spyOn(SafeLogger.prototype, 'event').mockImplementation(() => undefined);
    const { host, json, status } = harness();
    new ApiExceptionFilter().catch(
      new BadRequestException({ code: 'INVALID_INPUT', message: ['invalid field'] }),
      host,
    );

    expect(event).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'INVALID_INPUT', message: ['invalid field'] }),
    );
  });

  it('normalizes string HTTP errors and a missing correlation id', () => {
    const { host, json, request, status } = harness();
    delete request.correlationId;
    new ApiExceptionFilter().catch(new HttpException('teapot', 418), host);

    expect(status).toHaveBeenCalledWith(418);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'HTTP_418',
        correlationId: null,
        message: 'teapot',
      }),
    );
  });
});