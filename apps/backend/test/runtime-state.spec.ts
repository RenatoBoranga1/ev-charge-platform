import type { NextFunction, Response } from 'express';

import type { CorrelatedRequest } from '../src/common/correlation-id.middleware';
import { environment } from '../src/config/environment';
import { RuntimeRequestMiddleware } from '../src/runtime/runtime-request.middleware';
import { RuntimeStateService } from '../src/runtime/runtime-state.service';

describe('RuntimeStateService', () => {
  it('exposes component readiness and preserves draining during bootstrap', () => {
    const runtime = new RuntimeStateService();
    expect(runtime.componentReady('worker')).toBe(false);
    runtime.setComponentReady('worker', true);
    expect(runtime.componentReady('worker')).toBe(true);
    runtime.setComponentReady('worker', false);
    runtime.markDraining();
    runtime.onApplicationBootstrap();
    expect(runtime.snapshot()).toEqual({ inFlight: 0, phase: 'draining' });
  });

  it('reports immediate idle and drains during application shutdown', async () => {
    const runtime = new RuntimeStateService();
    runtime.onApplicationBootstrap();
    await expect(runtime.waitForIdle(10)).resolves.toBe(true);
    await expect(runtime.beforeApplicationShutdown('SIGTERM')).resolves.toBeUndefined();
    expect(runtime.snapshot().phase).toBe('draining');
  });
  it('waits for in-flight work and releases exactly once', async () => {
    const runtime = new RuntimeStateService();
    runtime.onApplicationBootstrap();
    const release = runtime.beginOperation();
    runtime.markDraining();
    const waiting = runtime.waitForIdle(1_000);
    release();
    release();

    await expect(waiting).resolves.toBe(true);
    expect(runtime.snapshot()).toEqual({ inFlight: 0, phase: 'draining' });
    expect(() => runtime.beginOperation()).toThrow('Instance is draining');
  });

  it('times out without pretending work drained', async () => {
    const runtime = new RuntimeStateService();
    runtime.beginOperation();

    await expect(runtime.waitForIdle(5)).resolves.toBe(false);
    expect(runtime.snapshot().inFlight).toBe(1);
  });
  it('times out shutdown safely and does not release concurrent work early', async () => {
    const runtime = new RuntimeStateService();
    const firstRelease = runtime.beginOperation();
    const secondRelease = runtime.beginOperation();
    firstRelease();
    expect(runtime.snapshot().inFlight).toBe(1);

    const originalTimeout = environment.gracefulShutdownTimeoutMs;
    environment.gracefulShutdownTimeoutMs = 5;
    try {
      await expect(runtime.beforeApplicationShutdown('SIGINT')).resolves.toBeUndefined();
      expect(runtime.snapshot()).toEqual({ inFlight: 1, phase: 'draining' });
    } finally {
      environment.gracefulShutdownTimeoutMs = originalTimeout;
      secondRelease();
    }
  });
});

describe('RuntimeRequestMiddleware', () => {
  function response() {
    const listeners = new Map<string, () => void>();
    return {
      json: jest.fn(),
      listeners,
      once: jest.fn((event: string, listener: () => void) => {
        listeners.set(event, listener);
      }),
      status: jest.fn().mockReturnThis(),
    };
  }

  it('tracks a request until the response finishes', () => {
    const runtime = new RuntimeStateService();
    runtime.onApplicationBootstrap();
    const middleware = new RuntimeRequestMiddleware(runtime);
    const reply = response();
    const request = {
      correlationId: 'correlation-1',
      originalUrl: '/v1/stations',
      path: '/v1/stations',
    } as CorrelatedRequest;

    middleware.use(request, reply as unknown as Response, jest.fn() as NextFunction);
    expect(runtime.snapshot().inFlight).toBe(1);
    reply.listeners.get('finish')?.();
    reply.listeners.get('close')?.();
    expect(runtime.snapshot().inFlight).toBe(0);
  });

  it('keeps probes available but rejects traffic while draining', () => {
    const runtime = new RuntimeStateService();
    runtime.markDraining();
    const middleware = new RuntimeRequestMiddleware(runtime);
    const next = jest.fn();
    middleware.use(
      { path: '/health/ready' } as CorrelatedRequest,
      response() as unknown as Response,
      next,
    );
    expect(next).toHaveBeenCalled();

    const reply = response();
    middleware.use(
      {
        correlationId: 'correlation-2',
        originalUrl: '/v1/charging-sessions',
        path: '/v1/charging-sessions',
      } as CorrelatedRequest,
      reply as unknown as Response,
      jest.fn(),
    );
    expect(reply.status).toHaveBeenCalledWith(503);
    expect(reply.json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'INSTANCE_DRAINING',
        correlationId: 'correlation-2',
      }),
    );
  });
});
