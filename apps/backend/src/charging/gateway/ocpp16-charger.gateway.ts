import { Injectable } from '@nestjs/common';

import { DistributedOcppCommandRouter } from '../../ocpp/distributed-ocpp-command-router.service';
import {
  ChargerGateway,
  type RegisterConnectorCommand,
  type StartChargeCommand,
  type StartChargeResult,
  type StopChargeResult,
} from './charger-gateway';

@Injectable()
export class Ocpp16ChargerGateway extends ChargerGateway {
  constructor(private readonly commandRouter: DistributedOcppCommandRouter) {
    super();
  }

  async registerConnector(command: RegisterConnectorCommand): Promise<void> {
    await this.commandRouter.assertConnectorConnected(command.connectorId);
  }

  start(command: StartChargeCommand): Promise<StartChargeResult> {
    return this.commandRouter.startSession(command.connectorId, command.sessionId);
  }

  async stop(sessionId: string): Promise<StopChargeResult> {
    return { meterStopWh: await this.commandRouter.stopSession(sessionId) };
  }
}