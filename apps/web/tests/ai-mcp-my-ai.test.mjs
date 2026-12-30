import test from 'node:test';
import { myAiScenarios, pureChecks } from './ai-mcp-my-ai-scenarios.mjs';
import { createMemoryStore } from './helpers/ai-memory-store.ts';

myAiScenarios(test, async () => createMemoryStore());
pureChecks(test);
import { phase2Scenarios, phase2PureChecks, missingTablesCheck } from './ai-mcp-phase2-scenarios.mjs';
phase2Scenarios(test, async () => createMemoryStore());
phase2PureChecks(test);
missingTablesCheck(test, async () => createMemoryStore());
import { keySafetyScenarios, keySafetyPureChecks, missingAccessTableCheck } from './ai-mcp-key-safety-scenarios.mjs';
keySafetyScenarios(test, async () => createMemoryStore());
keySafetyPureChecks(test);
missingAccessTableCheck(test, async () => createMemoryStore());
