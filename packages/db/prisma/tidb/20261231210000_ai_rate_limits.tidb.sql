-- Run in the TiDB SQL editor BEFORE redeploying. Safe to run twice.
-- 1. Per-IP limit on new AI app registrations
ALTER TABLE `test`.`AiOAuthClient` ADD COLUMN IF NOT EXISTS `registrantIpHash` VARCHAR(64) NULL;
CREATE INDEX IF NOT EXISTS `AiOAuthClient_registrantIpHash_createdAt_idx` ON `test`.`AiOAuthClient`(`registrantIpHash`, `createdAt`);

-- 2. Fast count of each AI's recent tool calls (the AiAccessLog table must exist;
--    if this line says the table doesn't exist, run 20261230200000_ai_access_log.tidb.sql first)
CREATE INDEX IF NOT EXISTS `AiAccessLog_agentId_createdAt_idx` ON `test`.`AiAccessLog`(`agentId`, `createdAt`);
