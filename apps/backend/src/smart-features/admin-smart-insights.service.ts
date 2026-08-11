import { Injectable } from '@nestjs/common';

import { environment } from '../config/environment';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class AdminSmartInsightsService {
  constructor(private readonly prisma: PrismaService) {}

  async get(tenantId: string) {
    const [recommendations, predictions] = await Promise.all([
      this.prisma.smartRecommendationEvent.findMany({
        where: { tenantId, deletedAt: null },
        select: { fallbackUsed: true, feedbackType: true, latencyMs: true },
        take: 1000,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.smartPredictionSnapshot.findMany({
        where: { tenantId, deletedAt: null },
        select: { confidence: true, durationErrorSeconds: true },
        take: 1000,
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    const average = (values: number[]): number | null => values.length
      ? Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2))
      : null;
    const selected = recommendations.filter((item) => item.feedbackType === 'SELECTED').length;
    const durationErrors = predictions
      .map((item) => item.durationErrorSeconds)
      .filter((value): value is number => value !== null)
      .map(Math.abs);
    return {
      assistantProvider: environment.aiProvider,
      averagePredictionErrorSeconds: average(durationErrors),
      averageRankingLatencyMs: average(recommendations.map((item) => item.latencyMs)),
      confidence: {
        high: predictions.filter((item) => item.confidence === 'HIGH').length,
        low: predictions.filter((item) => item.confidence === 'LOW').length,
        medium: predictions.filter((item) => item.confidence === 'MEDIUM').length,
      },
      fallbackRate: recommendations.length
        ? Number((recommendations.filter((item) => item.fallbackUsed).length / recommendations.length).toFixed(4))
        : 0,
      predictionCount: predictions.length,
      recommendationCount: recommendations.length,
      selectionRate: recommendations.length ? Number((selected / recommendations.length).toFixed(4)) : 0,
    };
  }
}
