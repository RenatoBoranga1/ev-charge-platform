export const AI_PROVIDER = Symbol('AI_PROVIDER');

export interface AiProviderInput {
  intent: string;
  toolResult: unknown;
}

export interface AiProviderResult {
  costMinor?: number;
  message: string;
  provider: string;
  tokens: { input: number; output: number };
}

export interface AiProvider {
  generate(input: AiProviderInput): Promise<AiProviderResult>;
}
