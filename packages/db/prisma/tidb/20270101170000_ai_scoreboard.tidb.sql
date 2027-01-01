-- TiDB Cloud SQL editor version of migration 20270101170000_ai_scoreboard.
-- Safe to run more than once. Adds one table; changes no existing table.
-- Run before merging feature/ai-scoreboard (if run later, the scoreboard works but the owner can't add result points until it is).
CREATE TABLE IF NOT EXISTS `test`.`AiScoreAward` (
    `id` VARCHAR(191) NOT NULL,
    `ownerUserId` VARCHAR(191) NOT NULL,
    `agentId` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(20) NOT NULL,
    `points` INTEGER NOT NULL,
    `amountNaira` INTEGER NULL,
    `note` VARCHAR(300) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `AiScoreAward_ownerUserId_createdAt_idx`(`ownerUserId`, `createdAt`),
    INDEX `AiScoreAward_agentId_createdAt_idx`(`agentId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = 'test' AND TABLE_NAME = 'AiScoreAward';
