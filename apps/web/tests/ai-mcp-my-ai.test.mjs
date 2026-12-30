import test from 'node:test';
import { myAiScenarios, pureChecks } from './ai-mcp-my-ai-scenarios.mjs';
import { createMemoryStore } from './helpers/ai-memory-store.ts';

myAiScenarios(test, async () => createMemoryStore());
pureChecks(test);
