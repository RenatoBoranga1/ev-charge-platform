import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@solis/database';

import type { AuthUser } from '../auth/auth-user';
import { PrismaService } from '../database/prisma.service';
import { PrometheusMetricsService } from '../observability/metrics/prometheus-metrics.service';
import { predictCharging } from './domain/prediction';
import type { CreateSmartPredictionDto } from './dto/smart-prediction.dto';

@Injectable()
export class SmartPredictionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly metrics: PrometheusMetricsService,
  ) {}

  async create(input: CreateSmartPredictionDto, user: AuthUser) {
    const [vehicle, connector] = await Promise.all([
      this.prisma.vehicle.findFirst({ where: { id: input.vehicleId, userId: user.sub, deletedAt: null } }),
      this.prisma.connector.findFirst({
        where: {
          id: input.connectorId,
          deletedAt: null,
          evse: { chargePoint: { station: { tenantId: user.tenantId, deletedAt: null } } },
        },
        include: { evse: { include: { chargePoint: { include: { station: { include: { tariffs: { where: { deletedAt: null }, orderBy: { validFrom: 'desc' }, take: 1 } } } } } } } },
      }),
    ]);
    const session = input.chargingSessionId
      ? await this.prisma.chargingSession.findFirst({
          where: {
            id: input.chargingSessionId,
            userId: user.sub,
            deletedAt: null,
            station: { tenantId: user.tenantId },
          },
          include: { meterValues: { orderBy: { sampledAt: 'desc' }, take: 10 } },
        })
      : null;
    if (!vehicle || !connector) throw new NotFoundException('Veículo ou conector não encontrado.');
    if (input.chargingSessionId && !session) throw new NotFoundException('Sessão não encontrada.');
    if (session && (session.connectorId !== connector.id || session.vehicleId !== vehicle.id)) {
      throw new BadRequestException('Sessão, veículo e conector não correspondem.');
    }
    const tariff = connector.evse.chargePoint.station.tariffs[0];
    const observed = session?.meterValues
      .map((value) => Number(value.powerKw))
      .filter((value) => value > 0);
    const prediction = predictCharging({
      activationFee: Number(tariff?.activationFee ?? 0),
      batteryCapacityKwh: Number(vehicle.batteryCapacityKwh),
      connectorPowerKw: Number(connector.maximumPowerKw),
      consumptionKwhPer100Km: Number(vehicle.averageConsumptionKwhPer100Km) || null,
      initialSoc: input.initialSoc,
      observedPowerKw: observed?.length ? observed.reduce((sum, value) => sum + value, 0) / observed.length : null,
      parkingPricePerHour: Number(tariff?.parkingFeeHour ?? 0),
      pricePerKwh: Number(tariff?.pricePerKwh ?? 0),
      targetSoc: input.targetSoc,
      vehiclePowerLimitKw: connector.currentType === 'DC'
        ? Number(vehicle.maximumDcPowerKw) || null
        : Number(vehicle.maximumAcPowerKw) || null,
    });
    const actualDurationSeconds = session?.status === 'COMPLETED' && session.startedAt && session.completedAt
      ? Math.floor((session.completedAt.getTime() - session.startedAt.getTime()) / 1000)
      : undefined;
    const actualCost = session?.status === 'COMPLETED' ? Number(session.totalAmount) : undefined;
    const data = {
      actualCost,
      actualDurationSeconds,
      actualEnergyKwh: session?.status === 'COMPLETED' ? session.energyKwh : undefined,
      addedRangeKm: prediction.addedRangeKm,
      basis: prediction.basis as Prisma.InputJsonValue,
      chargingSessionId: session?.id,
      confidence: prediction.confidence,
      connectorId: connector.id,
      costError: actualCost === undefined ? undefined : actualCost - prediction.expectedCost,
      durationErrorSeconds: actualDurationSeconds === undefined
        ? undefined
        : actualDurationSeconds - prediction.expectedDurationSeconds,
      expectedCost: prediction.expectedCost,
      expectedDurationSeconds: prediction.expectedDurationSeconds,
      initialSoc: input.initialSoc,
      maximumCost: prediction.maximumCost,
      maximumDurationSeconds: prediction.maximumDurationSeconds,
      minimumCost: prediction.minimumCost,
      minimumDurationSeconds: prediction.minimumDurationSeconds,
      predictedEnergyKwh: prediction.predictedEnergyKwh,
      reconciledAt: actualDurationSeconds === undefined ? undefined : new Date(),
      stationId: connector.evse.chargePoint.stationId,
      targetSoc: input.targetSoc,
      tenantId: user.tenantId,
      userId: user.sub,
      vehicleId: vehicle.id,
    };
    const snapshot = session
      ? await this.prisma.smartPredictionSnapshot.upsert({
          where: { chargingSessionId: session.id },
          create: data,
          update: { ...data, version: { increment: 1 } },
        })
      : await this.prisma.smartPredictionSnapshot.create({ data });
    this.metrics.increment('smart_predictions_total', { confidence: prediction.confidence.toLowerCase() });
    if (actualDurationSeconds !== undefined) {
      this.metrics.observe('smart_prediction_error_seconds', Math.abs(actualDurationSeconds - prediction.expectedDurationSeconds));
    }
    return { id: snapshot.id, ...prediction };
  }

  async getBySession(sessionId: string, user: AuthUser) {
    const snapshot = await this.prisma.smartPredictionSnapshot.findFirst({
      where: { chargingSessionId: sessionId, tenantId: user.tenantId, userId: user.sub, deletedAt: null },
    });
    if (!snapshot) throw new NotFoundException('Previsão da sessão não encontrada.');
    return {
      addedRangeKm: snapshot.addedRangeKm === null ? null : Number(snapshot.addedRangeKm),
      basis: snapshot.basis,
      confidence: snapshot.confidence,
      expectedCost: Number(snapshot.expectedCost),
      expectedDurationSeconds: snapshot.expectedDurationSeconds,
      id: snapshot.id,
      maximumCost: Number(snapshot.maximumCost),
      maximumDurationSeconds: snapshot.maximumDurationSeconds,
      minimumCost: Number(snapshot.minimumCost),
      minimumDurationSeconds: snapshot.minimumDurationSeconds,
      predictedEnergyKwh: Number(snapshot.predictedEnergyKwh),
    };
  }
}
