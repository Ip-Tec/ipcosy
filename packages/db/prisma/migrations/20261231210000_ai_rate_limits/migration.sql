-- AlterTable
ALTER TABLE `AiOAuthClient` ADD COLUMN `registrantIpHash` VARCHAR(64) NULL;

-- CreateIndex
CREATE INDEX `AiOAuthClient_registrantIpHash_createdAt_idx` ON `AiOAuthClient`(`registrantIpHash`, `createdAt`);

-- CreateIndex
CREATE INDEX `AiAccessLog_agentId_createdAt_idx` ON `AiAccessLog`(`agentId`, `createdAt`);
