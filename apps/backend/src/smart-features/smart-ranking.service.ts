import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@solis/database';

import type { AuthUser } from '../auth/auth-user';
import { PrismaService } from '../database/prisma.service';
import { PrometheusMetricsService } from '../observability/metrics/prometheus-metrics.service';
import { operationTracer } from '../observability/tracing/operation-tracer';
import { StationsService } from '../stations/stations.service';
import { SMART_RANKING_VERSION, rankStations } from './domain/ranking';
import type { RecommendationFeedbackDto, SmartRecommendationsQueryDto } from './dto/smart-recommendations.dto';
import { SmartPreferencesService } from './smart-preferences.service';

@Injectable()
export class SmartRankingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stations: StationsService,
    private readonly preferences: SmartPreferencesService,
    private readonly metrics: PrometheusMetricsService,
  ) {}

  recommend(query: SmartRecommendationsQueryDto, user: AuthUser) {
    return operationTracer.run('smart.recommendations', { 'smart.version': SMART_RANKING_VERSION }, async () => {
      const started = Date.now();
      const vehicle = await this.prisma.vehicle.findFirst({
        where: {
          ...(query.vehicleId ? { id: query.vehicleId } : { isDefault: true }),
          userId: user.sub,
          deletedAt: null,
          status: 'ACTIVE',
        },
      });
      if (!vehicle) throw new NotFoundException('Cadastre um veículo ativo para receber recomendações.');
      const preferences = await this.preferences.get(user);
      const stations = await this.stations.nearby({
        distanceKm: query.distanceKm,
        latitude: query.latitude,
        longitude: query.longitude,
        maximumPricePerKwh: preferences.explicit.maximumPricePerKwh ?? query.maximumPricePerKwh,
        minimumPowerKw: query.minimumPowerKw,
      }, user.tenantId);
      const history = await this.prisma.chargingSession.findMany({
        where: {
          userId: user.sub,
          status: 'COMPLETED',
          deletedAt: null,
          station: { tenantId: user.tenantId },
        },
        select: { stationId: true },
        take: 100,
      });
      const visitCounts = new Map<string, number>();
      if (preferences.personalizationEnabled) {
        history.forEach(({ stationId }) => visitCounts.set(stationId, (visitCounts.get(stationId) ?? 0) + 1));
      }
      const result = rankStations(
        stations.map((station) => ({
          connectors: station.connectors,
          distanceKm: station.distanceKm,
          historicalVisits: visitCounts.get(station.id) ?? 0,
          id: station.id,
          name: station.name,
          pricePerKwh: station.pricePerKwh,
          status: station.status,
        })),
        {
          maximumAcPowerKw: Number(vehicle.maximumAcPowerKw),
          maximumDcPowerKw: Number(vehicle.maximumDcPowerKw),
          plugTypes: vehicle.supportedPlugTypes,
        },
        {
          preferredPlugTypes: preferences.explicit.preferredPlugTypes,
          preferredStationIds: [
            ...(preferences.explicit.preferredStationIds ?? []),
            ...preferences.inferred.preferredStationIds,
          ],
        },
      );
      const recommendations = result.recommendations.slice(0, query.limit).map((ranked) => ({
        ...ranked,
        station: stations.find((station) => station.id === ranked.id)!,
      }));
      const latencyMs = Date.now() - started;
      const event = await this.prisma.smartRecommendationEvent.create({
        data: {
          candidateCount: stations.length,
          fallbackUsed: result.fallbackUsed,
          latencyMs,
          rankingVersion: SMART_RANKING_VERSION,
          recommendations: recommendations.map(({ id, score, components }) => ({ id, score, components })) as unknown as Prisma.InputJsonValue,
          tenantId: user.tenantId,
          userId: user.sub,
          vehicleId: vehicle.id,
        },
        select: { id: true },
      });
      this.metrics.observe('smart_ranking_duration_seconds', latencyMs / 1000);
      this.metrics.increment('smart_candidates_evaluated_total', {}, stations.length);
      this.metrics.increment('smart_recommendations_total', { result: recommendations.length ? 'generated' : 'empty' });
      if (result.fallbackUsed) this.metrics.increment('smart_recommendation_fallbacks_total', { reason: 'no_available_connector' });
      return {
        eventId: event.id,
        fallbackUsed: result.fallbackUsed,
        rankingVersion: SMART_RANKING_VERSION,
        recommendations,
      };
    });
  }

  async feedback(eventId: string, input: RecommendationFeedbackDto, user: AuthUser) {
    const event = await this.prisma.smartRecommendationEvent.findFirst({
      where: { id: eventId, tenantId: user.tenantId, userId: user.sub, deletedAt: null },
    });
    if (!event) throw new NotFoundException('Recomendação não encontrada.');
    if (input.stationId && input.feedbackType === 'SELECTED') {
      const payload = Array.isArray(event.recommendations) ? event.recommendations : [];
      const belongs = payload.some((item) =>
        item && typeof item === 'object' && !Array.isArray(item) && item.id === input.stationId,
      );
      if (!belongs) throw new NotFoundException('Estação não pertence a esta recomendação.');
    }
    const updated = await this.prisma.smartRecommendationEvent.update({
      where: { id: event.id },
      data: {
        feedbackAt: new Date(),
        feedbackType: input.feedbackType,
        selectedStationId: input.feedbackType === 'SELECTED' ? input.stationId : null,
      },
      select: { feedbackAt: true, feedbackType: true, id: true, selectedStationId: true },
    });
    this.metrics.increment('smart_recommendations_total', { result: input.feedbackType.toLowerCase() });
    return updated;
  }
}
