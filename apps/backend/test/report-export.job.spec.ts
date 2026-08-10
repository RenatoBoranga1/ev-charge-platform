import { environment } from '../src/config/environment';
import { ReportExportJob } from '../src/report-exports/report-export.job';

describe('ReportExportJob', () => {
  const originalEnabled = environment.reportExportEnabled;
  const originalScheduler = environment.schedulerEnabled;

  afterEach(() => {
    environment.reportExportEnabled = originalEnabled;
    environment.schedulerEnabled = originalScheduler;
    jest.useRealTimers();
  });

  it('runs under runtime operation tracking and drains on shutdown', async () => {
    environment.reportExportEnabled = true;
    environment.schedulerEnabled = true;
    jest.useFakeTimers();
    const reports = { processNext: jest.fn().mockResolvedValue(true) };
    const release = jest.fn();
    const runtime = {
      beginOperation: jest.fn(() => release),
      setComponentReady: jest.fn(),
    };
    const job = new ReportExportJob(reports as never, runtime as never);
    job.onModuleInit();
    await job.runOnce();
    await job.onModuleDestroy();
    expect(reports.processNext).toHaveBeenCalled();
    expect(release).toHaveBeenCalled();
    expect(runtime.setComponentReady).toHaveBeenCalledWith('report-export', false);
  });

  it('runs the scheduled callback and refuses work while the runtime is draining', async () => {
    environment.reportExportEnabled = true;
    environment.schedulerEnabled = true;
    jest.useFakeTimers();
    const reports = { processNext: jest.fn().mockResolvedValue(false) };
    const runtime = {
      beginOperation: jest.fn(() => {
        throw new Error('draining');
      }),
      setComponentReady: jest.fn(),
    };
    const job = new ReportExportJob(reports as never, runtime as never);
    job.onModuleInit();
    await jest.advanceTimersByTimeAsync(environment.reportExportIntervalMs);
    await job.runOnce();
    await job.onModuleDestroy();
    expect(runtime.beginOperation).toHaveBeenCalled();
    expect(reports.processNext).not.toHaveBeenCalled();
  });

  it('absorbs an in-flight worker rejection while draining', async () => {
    const reports = { processNext: jest.fn() };
    const runtime = { beginOperation: jest.fn(), setComponentReady: jest.fn() };
    const job = new ReportExportJob(reports as never, runtime as never);
    (job as unknown as { running: Promise<void> }).running = Promise.reject(
      new Error('worker stopped'),
    );
    await expect(job.onModuleDestroy()).resolves.toBeUndefined();
  });
  it('stays disabled when the scheduler is disabled', async () => {
    environment.schedulerEnabled = false;
    const reports = { processNext: jest.fn() };
    const runtime = { beginOperation: jest.fn(), setComponentReady: jest.fn() };
    const job = new ReportExportJob(reports as never, runtime as never);
    job.onModuleInit();
    await job.onModuleDestroy();
    expect(reports.processNext).not.toHaveBeenCalled();
  });
});
