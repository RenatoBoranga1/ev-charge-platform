import { randomUUID } from 'node:crypto';

import {
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import type Redis from 'ioredis';

import { SafeLogger } from '../common/safe-logger';
import { environment } from '../config/environment';
import { PrismaService } from '../database/prisma.service';
import {
  type ChargePointOwnership,
  ChargePointOwnershipService,
} from '../distributed/charge-point-ownership.service';
import { DistributedRateLimiterService } from '../distributed/distributed-rate-limiter.service';
import {
  InstanceRegistry,
  type ServiceInstance,
} from '../distributed/instance-registry.service';
import { applicationMetrics } from '../observability/metrics/prometheus-metrics.service';
import { RedisService } from '../redis/redis.service';
import { Ocpp16CentralSystemService, type OcppStartResult } from './ocpp16-central-system.service';

type CommandKind = 'START_SESSION' | 'STOP_SESSION';

interface DistributedCommand {
  chargePointId: string;
  chargePointIdentity: string;
  commandId: string;
  connectorId: string;
  connectionId: string;
  correlationId: string;
  expiresAt: string;
  fencingToken: string;
  idempotencyKey: string;
  kind: CommandKind;
  requesterInstanceId: string;
  sessionId: string;
}

type DistributedResult =
  | {
      commandId: string;
      errorCode: string;
      errorMessage: string;
      ok: false;
    }
  | {
      commandId: string;
      meterStartWh?: string;
      meterStopWh?: string;
      ok: true;
      powerKw?: number;
    };

type RedisEntry = [messageId: string, fields: string[]];

const commandGroup = 'ocpp-command-executors-v1';
const commandPrefix = 'solis:ocpp:commands:';
const resultPrefix = 'solis:ocpp:command-result:';
const resultTtlMs = 60_000;

function fieldsToMap(fields: string[]): Map<string, string> {
  const values = new Map<string, string>();
  for (let index = 0; index + 1 < fields.length; index += 2) {
    values.set(fields[index]!, fields[index + 1]!);
  }
  return values;
}

function redisEntries(value: unknown): RedisEntry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): RedisEntry[] => {
    if (
      !Array.isArray(entry) ||
      typeof entry[0] !== 'string' ||
      !Array.isArray(entry[1]) ||
      !entry[1].every((field) => typeof field === 'string')
    ) {
      return [];
    }
    return [[entry[0], entry[1]]];
  });
}

function readEntries(value: unknown): RedisEntry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((stream): RedisEntry[] =>
    Array.isArray(stream) ? redisEntries(stream[1]) : [],
  );
}

function claimedEntries(value: unknown): RedisEntry[] {
  return Array.isArray(value) ? redisEntries(value[1]) : [];
}

function isDistributedCommand(value: unknown): value is DistributedCommand {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const command = value as Partial<DistributedCommand>;
  return (
    command.kind !== undefined &&
    ['START_SESSION', 'STOP_SESSION'].includes(command.kind) &&
    [
      command.chargePointId,
      command.chargePointIdentity,
      command.commandId,
      command.connectorId,
      command.connectionId,
      command.correlationId,
      command.expiresAt,
      command.fencingToken,
      command.idempotencyKey,
      command.requesterInstanceId,
      command.sessionId,
    ].every((field) => typeof field === 'string' && field.length > 0 && field.length <= 128) &&
    /^\d+$/.test(command.fencingToken ?? '') &&
    Number.isFinite(Date.parse(command.expiresAt ?? ''))
  );
}

function parseCommand(fields: string[]): DistributedCommand {
  const serialized = fieldsToMap(fields).get('command');
  if (!serialized || Buffer.byteLength(serialized, 'utf8') > 16 * 1024) {
    throw new Error('Distributed OCPP command is missing or exceeds 16 KiB.');
  }
  const parsed: unknown = JSON.parse(serialized);
  if (!isDistributedCommand(parsed)) throw new Error('Distributed OCPP command is invalid.');
  return parsed;
}

function parseResult(serialized: string): DistributedResult {
  const parsed: unknown = JSON.parse(serialized);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Distributed OCPP result is invalid.');
  }
  const result = parsed as Record<string, unknown>;
  if (typeof result.commandId !== 'string' || typeof result.ok !== 'boolean') {
    throw new Error('Distributed OCPP result is invalid.');
  }
  if (result.ok) {
    if (
      (result.meterStartWh !== undefined &&
        (typeof result.meterStartWh !== 'string' || !/^\d+$/.test(result.meterStartWh))) ||
      (result.meterStopWh !== undefined &&
        (typeof result.meterStopWh !== 'string' || !/^\d+$/.test(result.meterStopWh))) ||
      (result.powerKw !== undefined &&
        (typeof result.powerKw !== 'number' ||
          !Number.isFinite(result.powerKw) ||
          result.powerKw < 0))
    ) {
      throw new Error('Distributed OCPP success result is invalid.');
    }
  } else if (
    typeof result.errorCode !== 'string' ||
    typeof result.errorMessage !== 'string' ||
    result.errorCode.length > 100 ||
    result.errorMessage.length > 500
  ) {
    throw new Error('Distributed OCPP failure result is invalid.');
  }
  return parsed as DistributedResult;
}

@Injectable()
export class DistributedOcppCommandRouter
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly instanceId = environment.instanceId;
  private readonly logger = new SafeLogger(DistributedOcppCommandRouter.name);
  private blockingClient?: Redis;
  private running = false;
  private worker?: Promise<void>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly ownership: ChargePointOwnershipService,
    private readonly instances: InstanceRegistry,
    private readonly centralSystem: Ocpp16CentralSystemService,
    private readonly rateLimiter: DistributedRateLimiterService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!environment.ocppEnabled) return;
    const client = this.redis.client.duplicate({
      enableOfflineQueue: false,
      lazyConnect: true,
      maxRetriesPerRequest: null,
    });
    await client.connect();
    this.blockingClient = client;
    await this.ensureGroup(client, this.streamKey(this.instanceId));
    this.running = true;
    this.worker = this.consumeLoop(client);
  }

  async onModuleDestroy(): Promise<void> {
    this.running = false;
    const client = this.blockingClient;
    this.blockingClient = undefined;
    if (client) client.disconnect(false);
    await this.worker?.catch(() => undefined);
    this.worker = undefined;
  }

  async assertConnectorConnected(connectorId: string): Promise<void> {
    const target = await this.targetForConnector(connectorId);
    await this.routableOwnership(target.chargePointId, target.identity);
  }

  async startSession(connectorId: string, sessionId: string): Promise<OcppStartResult> {
    const target = await this.targetForConnector(connectorId);
    const result = await this.dispatch(target, 'START_SESSION', sessionId, connectorId);
    if (!result.ok || result.meterStartWh === undefined || result.powerKw === undefined) {
      throw this.unavailable(result);
    }
    return { meterStartWh: BigInt(result.meterStartWh), powerKw: result.powerKw };
  }

  async stopSession(sessionId: string): Promise<bigint> {
    const transaction = await this.prisma.ocppTransaction.findUnique({
      include: { chargePoint: true },
      where: { chargingSessionId: sessionId },
    });
    const identity = transaction?.chargePoint.ocppIdentity;
    if (!transaction || !identity) {
      throw new ServiceUnavailableException({
        code: 'OCPP_TRANSACTION_NOT_FOUND',
        message: 'OCPP transaction was not found.',
      });
    }
    const result = await this.dispatch(
      { chargePointId: transaction.chargePointId, identity },
      'STOP_SESSION',
      sessionId,
      transaction.connectorId,
    );
    if (!result.ok || result.meterStopWh === undefined) throw this.unavailable(result);
    return BigInt(result.meterStopWh);
  }

  private async dispatch(
    target: { chargePointId: string; identity: string },
    kind: CommandKind,
    sessionId: string,
    connectorId: string,
  ): Promise<DistributedResult> {
    if (environment.rateLimitEnabled) {
      const decision = await this.rateLimiter.consume({
        key: target.identity,
        limit: environment.ocppRemoteCommandRateLimit,
        scope: 'ocpp_remote_command',
        ttlMs: 60_000,
      });
      if (decision.isBlocked) {
        throw new ServiceUnavailableException({
          code: 'OCPP_COMMAND_RATE_LIMITED',
          message: 'OCPP remote command rate limit exceeded.',
        });
      }
    }
    const owner = await this.routableOwnership(target.chargePointId, target.identity);
    const command: DistributedCommand = {
      chargePointId: target.chargePointId,
      chargePointIdentity: target.identity,
      commandId: randomUUID(),
      connectionId: owner.connectionId,
      connectorId,
      correlationId: randomUUID(),
      expiresAt: new Date(
        Date.now() + environment.ocppCommandTimeoutMs * 2 + 1_000,
      ).toISOString(),
      fencingToken: owner.fencingToken,
      idempotencyKey: `${kind}:${sessionId}`,
      kind,
      requesterInstanceId: this.instanceId,
      sessionId,
    };

    if (owner.instanceId === this.instanceId) return this.execute(command);

    try {
      await this.redis.client.call(
        'XADD',
        this.streamKey(owner.instanceId),
        'MAXLEN',
        '~',
        '10000',
        '*',
        'commandId',
        command.commandId,
        'command',
        JSON.stringify(command),
      );
      applicationMetrics.increment('ocpp_distributed_commands_total', {
        action: kind.toLowerCase(),
        result: 'published',
      });
      return await this.waitForResult(command);
    } catch (error) {
      applicationMetrics.increment('ocpp_distributed_command_errors_total', {
        operation: 'dispatch',
      });
      this.logger.event('error', 'ocpp.command_router.dispatch_failed', {
        commandId: command.commandId,
        errorName: error instanceof Error ? error.name : 'UnknownError',
        ownerInstanceId: owner.instanceId,
      });
      throw this.infrastructureUnavailable();
    }
  }

  private async waitForResult(command: DistributedCommand): Promise<DistributedResult> {
    const deadline = Date.parse(command.expiresAt);
    while (Date.now() < deadline) {
      const serialized = await this.redis.client.get(this.resultKey(command.commandId));
      if (serialized) {
        const result = parseResult(serialized);
        if (result.commandId !== command.commandId) {
          throw new Error('Distributed OCPP result correlation mismatch.');
        }
        return result;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    applicationMetrics.increment('ocpp_distributed_commands_total', {
      action: command.kind.toLowerCase(),
      result: 'timeout',
    });
    return {
      commandId: command.commandId,
      errorCode: 'OCPP_COMMAND_TIMED_OUT',
      errorMessage: 'The distributed OCPP command timed out.',
      ok: false,
    };
  }

  private async consumeLoop(client: Redis): Promise<void> {
    const stream = this.streamKey(this.instanceId);
    while (this.running) {
      try {
        const claimed = claimedEntries(
          await client.call(
            'XAUTOCLAIM',
            stream,
            commandGroup,
            this.instanceId,
            String(environment.ocppCommandTimeoutMs),
            '0-0',
            'COUNT',
            '10',
          ),
        );
        const fresh = readEntries(
          await client.call(
            'XREADGROUP',
            'GROUP',
            commandGroup,
            this.instanceId,
            'COUNT',
            '10',
            'BLOCK',
            '1000',
            'STREAMS',
            stream,
            '>',
          ),
        );
        const entries = [
          ...new Map([...claimed, ...fresh].map((entry) => [entry[0], entry])).values(),
        ];
        for (const entry of entries) await this.processEntry(stream, entry);
      } catch (error) {
        if (!this.running) return;
        applicationMetrics.increment('ocpp_distributed_command_errors_total', {
          operation: 'consume',
        });
        this.logger.event('error', 'ocpp.command_router.consume_failed', {
          errorName: error instanceof Error ? error.name : 'UnknownError',
          instanceId: this.instanceId,
        });
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
  }

  private async processEntry(stream: string, entry: RedisEntry): Promise<void> {
    const [messageId, fields] = entry;
    let command: DistributedCommand;
    try {
      command = parseCommand(fields);
    } catch (error) {
      this.logger.event('warn', 'ocpp.command_router.invalid_command', {
        errorName: error instanceof Error ? error.name : 'UnknownError',
        messageId,
      });
      await this.redis.client.call('XACK', stream, commandGroup, messageId);
      return;
    }

    const existing = await this.redis.client.get(this.resultKey(command.commandId));
    if (!existing) {
      const result = await this.execute(command);
      await this.redis.client.set(
        this.resultKey(command.commandId),
        JSON.stringify(result),
        'PX',
        Math.max(resultTtlMs, environment.ocppCommandTimeoutMs * 4),
        'NX',
      );
    }
    await this.redis.client.call('XACK', stream, commandGroup, messageId);
  }

  private async execute(command: DistributedCommand): Promise<DistributedResult> {
    try {
      if (Date.parse(command.expiresAt) <= Date.now()) {
        throw new Error('Distributed OCPP command expired before execution.');
      }
      const owner = await this.ownership.get(command.chargePointIdentity);
      if (!this.matches(owner, command) || !this.centralSystem.isConnected(command.chargePointIdentity)) {
        throw new Error('Charge point ownership changed before command execution.');
      }
      const instance = await this.instances.get(this.instanceId);
      if (!this.instances.isRoutable(instance)) {
        throw new Error('Owning instance is draining or unavailable.');
      }

      const result =
        command.kind === 'START_SESSION'
          ? await this.centralSystem.startSession(command.connectorId, command.sessionId)
          : await this.centralSystem.stopSession(command.sessionId);
      applicationMetrics.increment('ocpp_distributed_commands_total', {
        action: command.kind.toLowerCase(),
        result: 'accepted',
      });
      return command.kind === 'START_SESSION'
        ? {
            commandId: command.commandId,
            meterStartWh: (result as OcppStartResult).meterStartWh.toString(),
            ok: true,
            powerKw: (result as OcppStartResult).powerKw,
          }
        : {
            commandId: command.commandId,
            meterStopWh: (result as bigint).toString(),
            ok: true,
          };
    } catch (error) {
      const failure = this.commandFailure(error);
      applicationMetrics.increment('ocpp_distributed_commands_total', {
        action: command.kind.toLowerCase(),
        result: failure.metricResult,
      });
      return {
        commandId: command.commandId,
        errorCode: failure.code,
        errorMessage: failure.message,
        ok: false,
      };
    }
  }

  private async routableOwnership(
    chargePointId: string,
    identity: string,
  ): Promise<ChargePointOwnership> {
    let owner: ChargePointOwnership | null;
    try {
      owner = await this.ownership.get(identity);
    } catch (error) {
      this.logLookupFailure('ownership', error);
      throw this.infrastructureUnavailable();
    }
    if (
      !owner ||
      owner.chargePointId !== chargePointId ||
      Date.parse(owner.leaseExpiresAt) <= Date.now()
    ) {
      throw new ServiceUnavailableException({
        code: 'OCPP_CHARGE_POINT_OFFLINE',
        message: 'The OCPP charge point has no active owner.',
      });
    }
    let instance: ServiceInstance | null;
    try {
      instance = await this.instances.get(owner.instanceId);
    } catch (error) {
      this.logLookupFailure('instance', error);
      throw this.infrastructureUnavailable();
    }
    if (!this.instances.isRoutable(instance)) {
      throw new ServiceUnavailableException({
        code: 'OCPP_OWNER_UNAVAILABLE',
        message: 'The OCPP charge point owner is unavailable or draining.',
      });
    }
    return owner;
  }

  private matches(owner: ChargePointOwnership | null, command: DistributedCommand): boolean {
    return (
      owner?.chargePointId === command.chargePointId &&
      owner.instanceId === this.instanceId &&
      owner.connectionId === command.connectionId &&
      owner.fencingToken === command.fencingToken &&
      Date.parse(owner.leaseExpiresAt) > Date.now()
    );
  }

  private async targetForConnector(
    connectorId: string,
  ): Promise<{ chargePointId: string; identity: string }> {
    const connector = await this.prisma.connector.findUnique({
      include: { evse: { include: { chargePoint: true } } },
      where: { id: connectorId },
    });
    const chargePoint = connector?.evse.chargePoint;
    if (!chargePoint?.ocppIdentity) {
      throw new ServiceUnavailableException({
        code: 'OCPP_CONNECTOR_NOT_FOUND',
        message: 'The OCPP connector was not found.',
      });
    }
    return { chargePointId: chargePoint.id, identity: chargePoint.ocppIdentity };
  }

  private unavailable(result: DistributedResult): ServiceUnavailableException {
    return new ServiceUnavailableException(
      result.ok
        ? { code: 'OCPP_DISTRIBUTED_RESULT_INVALID', message: 'The OCPP result was incomplete.' }
        : { code: result.errorCode, message: result.errorMessage },
    );
  }

  private commandFailure(error: unknown): {
    code: string;
    message: string;
    metricResult: string;
  } {
    const message = error instanceof Error ? error.message.toLowerCase() : '';
    if (message.includes('timed out') || message.includes('expired')) {
      return {
        code: 'OCPP_COMMAND_TIMED_OUT',
        message: 'The OCPP command timed out.',
        metricResult: 'timeout',
      };
    }
    if (message.includes('rejected')) {
      return {
        code: 'OCPP_COMMAND_REJECTED',
        message: 'The charge point rejected the OCPP command.',
        metricResult: 'rejected',
      };
    }
    if (message.includes('ownership changed')) {
      return {
        code: 'OCPP_STALE_CONNECTION',
        message: 'The charge point connection changed before command execution.',
        metricResult: 'stale',
      };
    }
    return {
      code: 'OCPP_DISTRIBUTED_COMMAND_FAILED',
      message: 'The owning instance could not execute the OCPP command.',
      metricResult: 'failed',
    };
  }

  private infrastructureUnavailable(): ServiceUnavailableException {
    return new ServiceUnavailableException({
      code: 'OCPP_ROUTING_UNAVAILABLE',
      message: 'Distributed OCPP command routing is unavailable.',
    });
  }

  private logLookupFailure(operation: string, error: unknown): void {
    applicationMetrics.increment('ocpp_distributed_command_errors_total', { operation });
    this.logger.event('error', 'ocpp.command_router.lookup_failed', {
      errorName: error instanceof Error ? error.name : 'UnknownError',
      operation,
    });
  }

  private async ensureGroup(client: Redis, stream: string): Promise<void> {
    try {
      await client.call('XGROUP', 'CREATE', stream, commandGroup, '0', 'MKSTREAM');
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes('BUSYGROUP')) throw error;
    }
  }

  private streamKey(instanceId: string): string {
    return commandPrefix + instanceId;
  }

  private resultKey(commandId: string): string {
    return resultPrefix + commandId;
  }
}
