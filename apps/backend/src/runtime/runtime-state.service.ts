import {
  type BeforeApplicationShutdown,
  Injectable,
  type OnApplicationBootstrap,
  ServiceUnavailableException,
} from '@nestjs/common';

import { SafeLogger } from '../common/safe-logger';
import { environment } from '../config/environment';

export type RuntimePhase = 'starting' | 'ready' | 'draining';

@Injectable()
export class RuntimeStateService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new SafeLogger(RuntimeStateService.name);
  private readonly idleWaiters = new Set<() => void>();
  private readonly components = new Map<string, boolean>();
  private phase: RuntimePhase = 'starting';
  private inFlight = 0;

  onApplicationBootstrap(): void {
    if (this.phase === 'starting') this.phase = 'ready';
  }

  async beforeApplicationShutdown(signal?: string): Promise<void> {
    this.markDraining();
    const drained = await this.waitForIdle(environment.gracefulShutdownTimeoutMs);
    this.logger.event(drained ? 'info' : 'warn', 'runtime.shutdown.drain', {
      inFlight: this.inFlight,
      result: drained ? 'drained' : 'timeout',
      signal,
    });
  }

  beginOperation(): () => void {
    if (this.phase === 'draining') {
      throw new ServiceUnavailableException({
        code: 'INSTANCE_DRAINING',
        message: 'Instance is draining and cannot accept new operations.',
      });
    }
    this.inFlight += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.inFlight = Math.max(0, this.inFlight - 1);
      if (this.inFlight === 0) {
        for (const resolve of this.idleWaiters) resolve();
        this.idleWaiters.clear();
      }
    };
  }

  componentReady(name: string): boolean {
    return this.components.get(name) === true;
  }

  markDraining(): void {
    this.phase = 'draining';
  }

  setComponentReady(name: string, ready: boolean): void {
    this.components.set(name, ready);
  }

  snapshot(): { inFlight: number; phase: RuntimePhase } {
    return { inFlight: this.inFlight, phase: this.phase };
  }

  waitForIdle(timeoutMs: number): Promise<boolean> {
    if (this.inFlight === 0) return Promise.resolve(true);
    return new Promise((resolve) => {
      let settled = false;
      const finish = (result: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.idleWaiters.delete(onIdle);
        resolve(result);
      };
      const onIdle = () => finish(true);
      const timer = setTimeout(() => finish(false), timeoutMs);
      timer.unref();
      this.idleWaiters.add(onIdle);
    });
  }
}
