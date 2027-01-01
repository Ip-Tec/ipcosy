// Runs without the app's packages (no zod).
import test from 'node:test';
import { createMemoryStore } from './helpers/ai-memory-store.ts';
import { privacyOwnerScenarios } from './ai-privacy-owner-only.mjs';
privacyOwnerScenarios(test, async () => createMemoryStore());
