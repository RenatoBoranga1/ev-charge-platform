import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { type AuthUser, CurrentUser } from '../auth/auth-user';
import { RequireTenantFeatures } from '../tenancy/tenant-feature';
import { TenantFeatureGuard } from '../tenancy/tenant-feature.guard';
import { AssistantService } from './assistant/assistant.service';
import { AssistantMessageDto } from './dto/assistant.dto';
import { CreateSmartPredictionDto } from './dto/smart-prediction.dto';
import { UpdateSmartPreferencesDto } from './dto/smart-preferences.dto';
import { RecommendationFeedbackDto, SmartRecommendationsQueryDto } from './dto/smart-recommendations.dto';
import { SmartPredictionService } from './smart-prediction.service';
import { SmartPreferencesService } from './smart-preferences.service';
import { SmartRankingService } from './smart-ranking.service';

@ApiBearerAuth()
@ApiTags('smart-features')
@UseGuards(TenantFeatureGuard)
@RequireTenantFeatures('SMART_FEATURES')
@Controller('v1/smart')
export class SmartFeaturesController {
  constructor(
    private readonly ranking: SmartRankingService,
    private readonly prediction: SmartPredictionService,
    private readonly preferences: SmartPreferencesService,
    private readonly assistant: AssistantService,
  ) {}

  @Get('recommendations')
  recommendations(@Query() query: SmartRecommendationsQueryDto, @CurrentUser() user: AuthUser) {
    return this.ranking.recommend(query, user);
  }

  @Post('recommendations/:id/feedback')
  feedback(
    @Param('id', new ParseUUIDPipe()) eventId: string,
    @Body() input: RecommendationFeedbackDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ranking.feedback(eventId, input, user);
  }

  @Post('predictions')
  createPrediction(@Body() input: CreateSmartPredictionDto, @CurrentUser() user: AuthUser) {
    return this.prediction.create(input, user);
  }

  @Get('predictions/sessions/:id')
  sessionPrediction(
    @Param('id', new ParseUUIDPipe()) sessionId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<unknown> {
    return this.prediction.getBySession(sessionId, user);
  }

  @Get('preferences')
  getPreferences(@CurrentUser() user: AuthUser): Promise<unknown> {
    return this.preferences.get(user);
  }

  @Patch('preferences')
  updatePreferences(@Body() input: UpdateSmartPreferencesDto, @CurrentUser() user: AuthUser): Promise<unknown> {
    return this.preferences.update(user, input);
  }

  @Post('assistant/messages')
  @RequireTenantFeatures('ASSISTANT')
  assistantMessage(@Body() input: AssistantMessageDto, @CurrentUser() user: AuthUser) {
    return this.assistant.reply(input, user);
  }
}
