import { environment } from '../src/config/environment';
import {
  currentObservabilityContext,
  runWithObservabilityContext,
  updateObservabilityContext,
} from '../src/common/observability-context';
import { SafeLogger } from '../src/common/safe-logger';
import { SensitiveDataRedactor } from '../src/common/sensitive-data-redactor';

describe('SensitiveDataRedactor', () => {
  it('redacts sensitive keys and secrets embedded in strings and errors', () => {
    const input: Record<string, unknown> = {
      authorization: 'Bearer should-never-appear',
      card: '4111 1111 1111 1111',
      error: new Error('password=hunter2 token=provider-value'),
      nested: { providerToken: 'provider-value', safe: 42n },
      password: 'hunter2',
      url: 'https://example.test/callback?signature=private-signature',
      jwt: 'abcdefghijk.abcdefghijk.abcdefghijk',
    };
    input.circular = input;
    const output = new SensitiveDataRedactor().redact(input) as Record<string, unknown>;
    const serialized = JSON.stringify(output);

    expect(output.authorization).toBe('[REDACTED]');
    expect(output.password).toBe('[REDACTED]');
    expect(output.circular).toBe('[CIRCULAR]');
    expect(serialized).not.toContain('hunter2');
    expect(serialized).not.toContain('provider-value');
    expect(serialized).not.toContain('4111');
    expect(serialized).not.toContain('abcdefghijk');
    expect(serialized).not.toContain('private-signature');
    expect(serialized).toContain('"safe":"42"');
  });

  it('bounds deep, large and unsupported values safely', () => {
    const deep: Record<string, unknown> = {};
    let cursor = deep;
    for (let index = 0; index < 10; index += 1) {
      const next: Record<string, unknown> = {};
      cursor.next = next;
      cursor = next;
    }
    const stacklessError = new Error('safe error');
    stacklessError.stack = undefined;
    const anonymous = Object.defineProperty(() => undefined, 'name', { value: '' });
    const output = new SensitiveDataRedactor().redact({
      anonymous,
      array: Array.from({ length: 60 }, (_, index) => index),
      date: new Date('2026-08-03T12:00:00.000Z'),
      deep,
      fn: function sample() {
        return undefined;
      },
      symbol: Symbol('safe-symbol'),
      symbolWithoutDescription: Symbol(),
      stacklessError,
    }) as Record<string, unknown>;

    expect(output.array).toHaveLength(50);
    expect(output.date).toBe('2026-08-03T12:00:00.000Z');
    expect(JSON.stringify(output.deep)).toContain('[MAX_DEPTH]');
    expect(output.fn).toBe('[FUNCTION:sample]');
    expect(output.anonymous).toBe('[FUNCTION:anonymous]');
    expect(output.symbol).toBe('safe-symbol');
    expect(output.symbolWithoutDescription).toBe('[SYMBOL]');
    expect(output.stacklessError).toEqual({
      message: 'safe error',
      name: 'Error',
      stack: undefined,
    });
  });
});

describe('SafeLogger', () => {
  const originalLevel = environment.logLevel;

  afterEach(() => {
    environment.logLevel = originalLevel;
    jest.restoreAllMocks();
  });

  it('emits canonical JSON with request context and immutable base fields', () => {
    environment.logLevel = 'info';
    const writes: string[] = [];
    const logger = new SafeLogger('payments', (_level, line) => writes.push(line));

    runWithObservabilityContext({ correlationId: 'correlation-1' }, () => {
      updateObservabilityContext({ tenantId: 'tenant-1', userId: 'user-1' });
      expect(currentObservabilityContext()).toEqual({
        correlationId: 'correlation-1',
        tenantId: 'tenant-1',
        userId: 'user-1',
      });
      logger.event('info', 'payment.intent.create', {
        event: 'forged',
        password: 'private',
        service: 'forged',
      });
    });

    const record = JSON.parse(writes[0]!) as Record<string, unknown>;
    expect(record).toMatchObject({
      correlationId: 'correlation-1',
      environment: environment.nodeEnv,
      event: 'payment.intent.create',
      level: 'info',
      password: '[REDACTED]',
      service: 'payments',
      tenantId: 'tenant-1',
      userId: 'user-1',
    });
    expect(record.timestamp).toEqual(expect.any(String));
  });

  it('filters levels and supports the Nest logger contract without leaking details', () => {
    environment.logLevel = 'warn';
    const writes: Array<{ level: string; line: string }> = [];
    const logger = new SafeLogger('backend', (level, line) => writes.push({ level, line }));
    logger.debug('debug');
    logger.verbose('verbose');
    logger.log('info');
    logger.warn('warning', 'NestContext');
    logger.error({ refreshToken: 'private' });
    logger.fatal('fatal');
    expect(writes.map(({ level }) => level)).toEqual(['warn', 'error', 'error']);
    expect(writes.map(({ line }) => line).join(' ')).not.toContain('private');
  });

  it('writes informational and error records to their respective process streams', () => {
    environment.logLevel = 'debug';
    const stdout = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderr = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const logger = new SafeLogger('backend');
    logger.log('started');
    logger.warn('degraded');
    expect(stdout).toHaveBeenCalledTimes(1);
    expect(stderr).toHaveBeenCalledTimes(1);
  });
});
