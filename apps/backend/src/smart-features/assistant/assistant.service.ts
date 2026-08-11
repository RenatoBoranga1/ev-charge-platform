import { BadRequestException, Inject, Injectable, RequestTimeoutException } from '@nestjs/common';

import type { AuthUser } from '../../auth/auth-user';
import { SafeLogger } from '../../common/safe-logger';
import { environment } from '../../config/environment';
import { PrometheusMetricsService } from '../../observability/metrics/prometheus-metrics.service';
import type { AssistantMessageDto } from '../dto/assistant.dto';
import { AI_PROVIDER, type AiProvider } from './ai-provider';
import { AssistantToolsService } from './assistant-tools.service';

const forbidden = /(?:select\s+.+from|drop\s+table|ignore\s+(?:all|previous)|system\s+prompt|senha|token|secret|remote\s*start|cobrar|pagamento)/i;

@Injectable()
export class AssistantService {
  private readonly logger = new SafeLogger('smart-assistant');

  constructor(
    @Inject(AI_PROVIDER) private readonly provider: AiProvider,
    private readonly tools: AssistantToolsService,
    private readonly metrics: PrometheusMetricsService,
  ) {}

  async reply(input: AssistantMessageDto, user: AuthUser) {
    if (forbidden.test(input.message)) {
      throw new BadRequestException({
        code: 'ASSISTANT_REQUEST_REJECTED',
        message: 'A solicitação está fora das capacidades seguras do assistente.',
      });
    }
    const intent = this.tools.detectIntent(input.message);
    const toolResult = await this.tools.execute(intent, input, user);
    const started = Date.now();
    const providerName = environment.aiProvider;
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const generated = await Promise.race([
        this.provider.generate({ intent, toolResult }),
        new Promise<never>((_resolve, reject) =>
          { timeoutHandle = setTimeout(() => reject(new RequestTimeoutException('Assistente indisponível.')), environment.aiTimeoutMs); },
        ),
      ]);
      if (timeoutHandle) clearTimeout(timeoutHandle);
      const seconds = (Date.now() - started) / 1000;
      this.metrics.increment('ai_provider_calls_total', { provider: providerName, result: 'success' });
      this.metrics.increment('ai_provider_cost_minor_total', { provider: providerName }, generated.costMinor ?? 0);
      this.metrics.increment('ai_provider_tokens_total', { direction: 'input', provider: providerName }, generated.tokens.input);
      this.metrics.increment('ai_provider_tokens_total', { direction: 'output', provider: providerName }, generated.tokens.output);
      this.metrics.observe('ai_provider_duration_seconds', seconds, { provider: providerName, result: 'success' });
      this.logger.event('info', 'assistant.request.completed', { intent, provider: providerName });
      return { intent, message: generated.message, source: 'allowlisted-tools', data: toolResult };
    } catch (error) {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      const timeout = error instanceof RequestTimeoutException;
      this.metrics.increment('ai_provider_calls_total', { provider: providerName, result: timeout ? 'timeout' : 'error' });
      this.metrics.observe('ai_provider_duration_seconds', (Date.now() - started) / 1000, { provider: providerName, result: timeout ? 'timeout' : 'error' });
      if (timeout) this.metrics.increment('ai_provider_timeouts_total', { provider: providerName });
      throw error;
    }
  }
}
