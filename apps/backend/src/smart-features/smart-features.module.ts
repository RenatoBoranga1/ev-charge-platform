import { Module } from '@nestjs/common';

import { AdminPermissionGuard } from '../admin/access/admin-permission.guard';
import { ChargingModule } from '../charging/charging.module';
import { environment } from '../config/environment';
import { StationsModule } from '../stations/stations.module';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { AI_PROVIDER } from './assistant/ai-provider';
import { AssistantService } from './assistant/assistant.service';
import { AssistantToolsService } from './assistant/assistant-tools.service';
import { DisabledAiProvider, MockAiProvider } from './assistant/mock-ai.provider';
import { AdminSmartInsightsController } from './admin-smart-insights.controller';
import { AdminSmartInsightsService } from './admin-smart-insights.service';
import { SmartFeaturesController } from './smart-features.controller';
import { SmartPredictionService } from './smart-prediction.service';
import { SmartPreferencesService } from './smart-preferences.service';
import { SmartRankingService } from './smart-ranking.service';

@Module({
  controllers: [AdminSmartInsightsController, SmartFeaturesController],
  imports: [ChargingModule, StationsModule, VehiclesModule],
  providers: [
    AdminPermissionGuard,
    AdminSmartInsightsService,
    AssistantService,
    AssistantToolsService,
    SmartPredictionService,
    SmartPreferencesService,
    SmartRankingService,
    {
      provide: AI_PROVIDER,
      useFactory: () => environment.aiProvider === 'mock' ? new MockAiProvider() : new DisabledAiProvider(),
    },
  ],
  exports: [SmartPredictionService, SmartRankingService],
})
export class SmartFeaturesModule {}
