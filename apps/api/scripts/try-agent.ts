// Sends one message to whichever agent LLM_PROVIDER selects and prints the turn.
// Usage: npx tsx --env-file-if-exists=.env scripts/try-agent.ts "אני רוצה זאב"
import { llmProvider } from '../src/providers/llm/index.js';
import { buildSystemPrompt } from '../src/providers/llm/system-prompt.js';
import { emptyBrief } from '../src/providers/llm/types.js';

const systemPrompt = buildSystemPrompt({
  name: 'Classic T-Shirt',
  description: '100% combed cotton, unisex fit. Print area is a square on the chest.',
});

const userMessage = process.argv[2] ?? 'אני רוצה זאב';

console.log(`--- provider: ${llmProvider.name}`);
console.log('--- user says:', userMessage, '\n');

const turn = await llmProvider.runTurn({
  systemPrompt,
  history: [],
  brief: { ...emptyBrief, artworkSource: 'GENERATE' },
  purpose: null,
  hasSourceImage: false,
  imageKind: null,
  versionCount: 0,
  userMessage,
});

console.log(JSON.stringify(turn, null, 2));
