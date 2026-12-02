import { config } from '../../platform/config.js';
import { agentSdkProvider } from './agent-sdk.provider.js';
import { anthropicApiProvider } from './anthropic-api.provider.js';
import { mockLLMProvider } from './mock.provider.js';
import type { LLMProvider } from './types.js';

function createLLMProvider(): LLMProvider {
  switch (config.LLM_PROVIDER) {
    case 'agent-sdk':
      return agentSdkProvider;
    case 'anthropic':
      return anthropicApiProvider;
    case 'mock':
      return mockLLMProvider;
    default:
      throw new Error(`Unknown LLM provider: ${config.LLM_PROVIDER as string}`);
  }
}

export const llmProvider = createLLMProvider();


/** Whether a call through this provider costs money and counts toward limits. */
export function isPaidLlm(provider: LLMProvider = llmProvider): boolean {
  return provider !== mockLLMProvider;
}
