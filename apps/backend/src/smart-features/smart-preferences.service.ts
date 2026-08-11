import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@solis/database';

import type { AuthUser } from '../auth/auth-user';
import { PrismaService } from '../database/prisma.service';
import type { UpdateSmartPreferencesDto } from './dto/smart-preferences.dto';

interface ExplicitPreferences {
  maximumPricePerKwh?: number;
  preferredPlugTypes?: string[];
  preferredStationIds?: string[];
  typicalTargetSoc?: number;
}

function objectValue(value: Prisma.JsonValue | null): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value
    : {};
}

function explicitFrom(value: Prisma.JsonValue | null): ExplicitPreferences {
  const smart = objectValue(objectValue(value).smart as Prisma.JsonValue);
  return {
    maximumPricePerKwh: typeof smart.maximumPricePerKwh === 'number' ? smart.maximumPricePerKwh : undefined,
    preferredPlugTypes: Array.isArray(smart.preferredPlugTypes)
      ? smart.preferredPlugTypes.filter((item): item is string => typeof item === 'string')
      : undefined,
    preferredStationIds: Array.isArray(smart.preferredStationIds)
      ? smart.preferredStationIds.filter((item): item is string => typeof item === 'string')
      : undefined,
    typicalTargetSoc: typeof smart.typicalTargetSoc === 'number' ? smart.typicalTargetSoc : undefined,
  };
}

@Injectable()
export class SmartPreferencesService {
  constructor(private readonly prisma: PrismaService) {}

  async get(user: AuthUser) {
    const record = await this.prisma.user.findFirst({
      where: { id: user.sub, tenantId: user.tenantId, deletedAt: null },
      select: { preferences: true, privacyPreferences: true, version: true },
    });
    if (!record) throw new NotFoundException('Usuário não encontrado.');
    const privacy = objectValue(record.privacyPreferences);
    const personalizationEnabled = privacy.smartPersonalization !== false;
    const inferred = personalizationEnabled ? await this.inferred(user) : { preferredStationIds: [] };
    return {
      evidence: personalizationEnabled ? 'Histórico agregado de sessões concluídas.' : 'Personalização desativada.',
      explicit: explicitFrom(record.preferences),
      inferred,
      personalizationEnabled,
      recordVersion: record.version,
    };
  }

  async update(user: AuthUser, input: UpdateSmartPreferencesDto) {
    const current = await this.prisma.user.findFirst({
      where: { id: user.sub, tenantId: user.tenantId, deletedAt: null },
      select: { preferences: true, privacyPreferences: true },
    });
    if (!current) throw new NotFoundException('Usuário não encontrado.');
    const preferences = objectValue(current.preferences);
    const privacy = objectValue(current.privacyPreferences);
    const smart = {
      ...explicitFrom(current.preferences),
      ...(input.maximumPricePerKwh === undefined ? {} : { maximumPricePerKwh: input.maximumPricePerKwh }),
      ...(input.preferredPlugTypes === undefined ? {} : { preferredPlugTypes: input.preferredPlugTypes }),
      ...(input.preferredStationIds === undefined ? {} : { preferredStationIds: input.preferredStationIds }),
      ...(input.typicalTargetSoc === undefined ? {} : { typicalTargetSoc: input.typicalTargetSoc }),
    };
    const updated = await this.prisma.user.updateMany({
      where: { id: user.sub, tenantId: user.tenantId, deletedAt: null, version: input.recordVersion },
      data: {
        preferences: { ...preferences, smart },
        privacyPreferences: {
          ...privacy,
          ...(input.personalizationEnabled === undefined
            ? {}
            : { smartPersonalization: input.personalizationEnabled }),
        },
        version: { increment: 1 },
      },
    });
    if (updated.count !== 1) throw new ConflictException('Preferências foram alteradas em outro dispositivo.');
    return this.get(user);
  }

  private async inferred(user: AuthUser): Promise<{ preferredStationIds: string[] }> {
    const sessions = await this.prisma.chargingSession.findMany({
      where: {
        userId: user.sub,
        status: 'COMPLETED',
        deletedAt: null,
        station: { tenantId: user.tenantId },
      },
      orderBy: { completedAt: 'desc' },
      select: { stationId: true },
      take: 100,
    });
    const counts = new Map<string, number>();
    sessions.forEach(({ stationId }) => counts.set(stationId, (counts.get(stationId) ?? 0) + 1));
    return {
      preferredStationIds: [...counts.entries()]
        .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
        .slice(0, 3)
        .map(([stationId]) => stationId),
    };
  }
}
