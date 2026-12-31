// Runs without the app's packages (no zod).
import test from 'node:test';
import { createMemoryStore } from './helpers/ai-memory-store.ts';
import { socialOwnerScenarios } from './ai-social-owner-only.mjs';
socialOwnerScenarios(test, async () => createMemoryStore());
