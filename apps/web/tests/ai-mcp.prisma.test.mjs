// Runs the same checks against a real MySQL/TiDB database through Prisma.
// Skipped unless AI_MCP_TEST_DATABASE_URL points at a throwaway database
// that already has the migrations applied. Never point it at production.
import test from 'node:test';
import { scenarios } from './ai-mcp-scenarios.mjs';
import { humanScenarios } from './ai-mcp-humans-scenarios.mjs';
import { myAiScenarios } from './ai-mcp-my-ai-scenarios.mjs';
import { phase2Scenarios } from './ai-mcp-phase2-scenarios.mjs';
import { keySafetyScenarios } from './ai-mcp-key-safety-scenarios.mjs';

const url = process.env.AI_MCP_TEST_DATABASE_URL;
if (!url) {
  test('Prisma store checks (set AI_MCP_TEST_DATABASE_URL to run)', { skip: true }, () => {});
} else {
  const { PrismaClient } = await import('@prisma/client');
  const { createPrismaStore } = await import('../src/lib/ai-mcp/prisma-store.ts');
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  test.after(() => prisma.$disconnect());
  scenarios(test, async () => createPrismaStore(prisma));
  humanScenarios(test, async () => createPrismaStore(prisma));
  myAiScenarios(test, async () => createPrismaStore(prisma));
  phase2Scenarios(test, async () => createPrismaStore(prisma));
  keySafetyScenarios(test, async () => createPrismaStore(prisma));
}
