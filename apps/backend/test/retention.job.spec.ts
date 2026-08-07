import { environment } from '../src/config/environment';
import { RetentionJob } from '../src/retention/retention.job';
import { RuntimeStateService } from '../src/runtime/runtime-state.service';

describe('RetentionJob lifecycle', () => {
  const original = {
    retentionEnabled: environment.retentionEnabled,
    retentionIntervalMs: environment.retentionIntervalMs,
    schedulerEnabled: environment.schedulerEnabled,
  };

  afterEach(() => Object.assign(environment, original));

  it('prevents overlap and waits for a running job while draining', async () => {
    environment.retentionEnabled = true;
    environment.retentionIntervalMs = 60_000;
    environment.schedulerEnabled = true;
    const runtime = new RuntimeStateService();
    runtime.onApplicationBootstrap();
    let complete!: () => void;
    const run = jest.fn(
      () => new Promise<void>((resolve) => {
        complete = resolve;
      }),
    );
    const job = new RetentionJob({ run } as never, runtime);
    job.onModuleInit();

    expect(runtime.componentReady('retention')).toBe(true);
    const first = job.runOnce();
    await job.runOnce();
    expect(run).toHaveBeenCalledTimes(1);
    complete();
    await first;
    runtime.markDraining();
    await job.runOnce();
    expect(run).toHaveBeenCalledTimes(1);

    await job.onModuleDestroy();
    expect(runtime.componentReady('retention')).toBe(false);
  });

  it('does not start unless scheduler and retention are enabled', () => {
    environment.retentionEnabled = false;
    environment.schedulerEnabled = true;
    const runtime = new RuntimeStateService();
    const job = new RetentionJob({ run: jest.fn() } as never, runtime);

    job.onModuleInit();
    expect(runtime.componentReady('retention')).toBe(false);
  });
});
