import { environment } from '../src/config/environment';
import { PaymentReconciliationJob } from '../src/payments/reconciliation/payment-reconciliation.job';
import { RuntimeStateService } from '../src/runtime/runtime-state.service';

describe('PaymentReconciliationJob lifecycle', () => {
  const originalScheduler = environment.schedulerEnabled;
  const originalReconciliation = environment.paymentReconciliationEnabled;

  afterEach(() => {
    environment.schedulerEnabled = originalScheduler;
    environment.paymentReconciliationEnabled = originalReconciliation;
  });

  it('prevents overlap, participates in draining and reports readiness', async () => {
    environment.schedulerEnabled = true;
    environment.paymentReconciliationEnabled = true;
    const runtime = new RuntimeStateService();
    runtime.onApplicationBootstrap();
    let complete!: () => void;
    const run = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          complete = resolve;
        }),
    );
    const job = new PaymentReconciliationJob({ run } as never, runtime);
    job.onModuleInit();

    expect(runtime.componentReady('scheduler')).toBe(true);
    const first = job.runOnce();
    await job.runOnce();
    expect(run).toHaveBeenCalledTimes(1);

    complete();
    await first;
    runtime.markDraining();
    await job.runOnce();
    expect(run).toHaveBeenCalledTimes(1);

    await job.onModuleDestroy();
    expect(runtime.componentReady('scheduler')).toBe(false);
  });

  it('stays disabled unless both feature flags are enabled', () => {
    environment.schedulerEnabled = true;
    environment.paymentReconciliationEnabled = false;
    const runtime = new RuntimeStateService();
    const job = new PaymentReconciliationJob({ run: jest.fn() } as never, runtime);

    job.onModuleInit();
    expect(runtime.componentReady('scheduler')).toBe(false);
  });
});
