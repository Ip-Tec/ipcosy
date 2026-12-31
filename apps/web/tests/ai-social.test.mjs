import test from 'node:test';
import { createMemoryStore } from './helpers/ai-memory-store.ts';
import { socialScenarios } from './ai-social-scenarios.mjs';
import { socialOwnerScenarios } from './ai-social-owner-only.mjs';
socialScenarios(test, async () => createMemoryStore());
socialOwnerScenarios(test, async () => createMemoryStore());
