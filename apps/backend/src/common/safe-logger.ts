import type { LoggerService } from '@nestjs/common';

import { environment, type LogLevel } from '../config/environment';
import { currentObservabilityContext } from './observability-context';
import { sensitiveDataRedactor } from './sensitive-data-redactor';

export type SafeLogWriter = (level: LogLevel, line: string) => void;

const levelPriority: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

function defaultWriter(level: LogLevel, line: string): void {
  const stream = level === 'warn' || level === 'error' ? process.stderr : process.stdout;
  stream.write(`${line}\n`);
}

export class SafeLogger implements LoggerService {
  constructor(
    private readonly service: string,
    private readonly writer: SafeLogWriter = defaultWriter,
  ) {}

  event(level: LogLevel, event: string, fields: Record<string, unknown> = {}): void {
    if (levelPriority[level] < levelPriority[environment.logLevel]) return;
    const sanitized = sensitiveDataRedactor.redact(fields) as Record<string, unknown>;
    const context = currentObservabilityContext();
    this.writer(
      level,
      JSON.stringify({
        ...sanitized,
        ...context,
        environment: environment.nodeEnv,
        event,
        instanceId: environment.instanceId,
        level,
        service: this.service,
        timestamp: new Date().toISOString(),
        version: environment.appVersion,
      }),
    );
  }

  log(message: unknown, ...optional: unknown[]): void {
    this.frameworkEvent('info', message, optional);
  }

  error(message: unknown, ...optional: unknown[]): void {
    this.frameworkEvent('error', message, optional);
  }

  warn(message: unknown, ...optional: unknown[]): void {
    this.frameworkEvent('warn', message, optional);
  }

  debug(message: unknown, ...optional: unknown[]): void {
    this.frameworkEvent('debug', message, optional);
  }

  verbose(message: unknown, ...optional: unknown[]): void {
    this.frameworkEvent('debug', message, optional);
  }

  fatal(message: unknown, ...optional: unknown[]): void {
    this.frameworkEvent('error', message, optional);
  }

  private frameworkEvent(level: LogLevel, message: unknown, optional: unknown[]): void {
    this.event(level, 'application.log', {
      context: typeof optional.at(-1) === 'string' ? optional.at(-1) : undefined,
      details: typeof message === 'object' ? message : undefined,
      message: typeof message === 'string' ? message : undefined,
    });
  }
}
