import { environment } from '../src/config/environment';
import { HealthService } from '../src/health/health.service';
import { RuntimeStateService } from '../src/runtime/runtime-state.service';

describe('HealthService', () => {
  const queryRaw = jest.fn();
  const count = jest.fn();
  const ping = jest.fn();
  const operationalSnapshot = jest.fn();
  const list = jest.fn();
  const isRoutable = jest.fn();
  const storageHealth = jest.fn();

  function createSubject(runtime = new RuntimeStateService()): HealthService {
    runtime.onApplicationBootstrap();
    runtime.setComponentReady('report-export', true);
    return new HealthService(
      { $queryRaw: queryRaw, outboxEvent: { count } } as never,
      { ping } as never,
      runtime,
      { operationalSnapshot } as never,
      { isRoutable, list } as never,
      { health: storageHealth } as never,
    );
  }

  beforeEach(() => {
    queryRaw.mockReset();
    count.mockReset();
    ping.mockReset();
    operationalSnapshot.mockReset();
    list.mockReset();
    isRoutable.mockReset();
    storageHealth.mockReset();
    storageHealth.mockResolvedValue(undefined);
    queryRaw.mockResolvedValueOnce([{ result: 1 }]).mockResolvedValueOnce([{ unresolved: 0 }]);
    ping.mockResolvedValue('PONG');
    count.mockResolvedValue(0);
    operationalSnapshot.mockReturnValue({
      connectedChargePoints: 0,
      listening: true,
      pendingCommands: 0,
    });
    list.mockResolvedValue([]);
    isRoutable.mockReturnValue(false);
  });

  it('keeps liveness independent of external dependencies', () => {
    expect(createSubject().live()).toEqual(
      expect.objectContaining({ service: 'solis-backend', status: 'ok' }),
    );
  });

  it('reports ready only when required dependencies and runtime are ready', async () => {
    const result = await createSubject().readiness();

    expect(result.status).toBe('ok');
    expect(result.checks.database.status).toBe('up');
    expect(result.checks.migrations.status).toBe('up');
    expect(result.checks.redis.status).toBe('up');
  });

  it('reports dependency failure without exposing errors', async () => {
    queryRaw.mockReset();
    queryRaw.mockRejectedValue(new Error('secret database topology'));
    const failed = await createSubject().readiness();

    expect(failed.status).toBe('unavailable');
    expect(JSON.stringify(failed)).not.toContain('secret database topology');
  });

  it('requires a routable external Outbox worker when configured', async () => {
    const originalEnabled = environment.outboxWorkerEnabled;
    const originalRequired = environment.outboxWorkerRequired;
    environment.outboxWorkerEnabled = false;
    environment.outboxWorkerRequired = true;
    list.mockResolvedValue([{ instanceId: 'worker-1', status: 'READY' }]);
    isRoutable.mockReturnValue(true);
    try {
      const result = await createSubject().readiness();
      expect(result.checks.outboxWorker.status).toBe('up');
      expect(result.status).toBe('ok');
      expect(list).toHaveBeenCalledWith('solis-outbox-worker');
    } finally {
      environment.outboxWorkerEnabled = originalEnabled;
      environment.outboxWorkerRequired = originalRequired;
    }
  });
  it('reports draining and missing explicitly enabled workers', async () => {
    const runtime = new RuntimeStateService();
    const service = createSubject(runtime);
    runtime.markDraining();
    expect((await service.readiness()).status).toBe('unavailable');

    queryRaw.mockReset();
    queryRaw.mockResolvedValueOnce([{ result: 1 }]).mockResolvedValueOnce([{ unresolved: 0 }]);
    const original = environment.outboxWorkerEnabled;
    environment.outboxWorkerEnabled = true;
    try {
      const result = await createSubject().readiness();
      expect(result.checks.outboxWorker.status).toBe('down');
      expect(result.status).toBe('unavailable');
    } finally {
      environment.outboxWorkerEnabled = original;
    }
  });
});
