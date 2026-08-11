import { Injectable } from '@nestjs/common';

import type { AuthUser } from '../../auth/auth-user';
import { ChargingService } from '../../charging/charging.service';
import { VehiclesService } from '../../vehicles/vehicles.service';
import type { AssistantMessageDto } from '../dto/assistant.dto';
import { SmartRankingService } from '../smart-ranking.service';

export type AssistantIntent = 'active_session' | 'recommendations' | 'unsupported' | 'vehicles';

@Injectable()
export class AssistantToolsService {
  constructor(
    private readonly ranking: SmartRankingService,
    private readonly charging: ChargingService,
    private readonly vehicles: VehiclesService,
  ) {}

  detectIntent(message: string): AssistantIntent {
    const normalized = message.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (/estacao|posto|carregar|perto|proxim/.test(normalized)) return 'recommendations';
    if (/sessao|recarga ativa|carregando/.test(normalized)) return 'active_session';
    if (/veiculo|carro|garagem/.test(normalized)) return 'vehicles';
    return 'unsupported';
  }

  async execute(intent: AssistantIntent, input: AssistantMessageDto, user: AuthUser): Promise<unknown> {
    if (intent === 'recommendations') {
      return this.ranking.recommend({
        distanceKm: 25,
        latitude: input.latitude ?? -23.55052,
        limit: 3,
        longitude: input.longitude ?? -46.633308,
        maximumPricePerKwh: 100,
        minimumPowerKw: 0,
      }, user);
    }
    if (intent === 'active_session') return this.charging.getActive(user);
    if (intent === 'vehicles') return this.vehicles.listForUser(user.sub);
    return null;
  }
}
