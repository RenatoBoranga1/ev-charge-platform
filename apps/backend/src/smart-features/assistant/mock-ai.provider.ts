import type { AiProvider, AiProviderInput, AiProviderResult } from './ai-provider';

export class MockAiProvider implements AiProvider {
  generate(input: AiProviderInput): Promise<AiProviderResult> {
    const messages: Record<string, string> = {
      active_session: 'Consultei sua sessão ativa. Os dados exibidos vêm da plataforma Solis.',
      recommendations: 'Comparei estações compatíveis usando distância, disponibilidade, preço, potência e suas preferências.',
      vehicles: 'Consultei os veículos da sua garagem.',
    };
    return Promise.resolve({
      costMinor: 0,
      message: messages[input.intent] ?? 'Posso ajudar com estações, veículos e sua sessão de recarga.',
      provider: 'mock',
      tokens: { input: 0, output: 0 },
    });
  }
}

export class DisabledAiProvider implements AiProvider {
  generate(input: AiProviderInput): Promise<AiProviderResult> {
    return Promise.resolve({
      costMinor: 0,
      message: input.intent === 'unsupported'
        ? 'Posso ajudar apenas com estações, veículos e sessões de recarga.'
        : 'Consulta concluída com regras determinísticas da plataforma.',
      provider: 'disabled',
      tokens: { input: 0, output: 0 },
    });
  }
}
