-- TiDB Cloud SQL editor version of migration 20261230190000_ai_attachments_schedules_profiles.
-- The editor ignores USE, so every table is written as `test`.<table>.
-- Safe to run more than once. Adds three tables; changes no existing table.

CREATE TABLE IF NOT EXISTS `test`.`AiAttachment` (
    `id` VARCHAR(191) NOT NULL,
    `ownerUserId` VARCHAR(191) NOT NULL,
    `threadId` VARCHAR(191) NULL,
    `messageId` VARCHAR(191) NULL,
    `kind` VARCHAR(8) NOT NULL,
    `name` VARCHAR(200) NOT NULL,
    `url` TEXT NULL,
    `fileToken` VARCHAR(400) NULL,
    `mimeType` VARCHAR(100) NULL,
    `sizeBytes` INTEGER NULL,
    `createdById` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `AiAttachment_messageId_idx`(`messageId`),
    INDEX `AiAttachment_createdById_createdAt_idx`(`createdById`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `test`.`AiSchedule` (
    `id` VARCHAR(191) NOT NULL,
    `ownerUserId` VARCHAR(191) NOT NULL,
    `threadId` VARCHAR(191) NOT NULL,
    `createdById` VARCHAR(191) NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `body` TEXT NOT NULL,
    `createTask` BOOLEAN NOT NULL DEFAULT false,
    `repeatKind` VARCHAR(16) NOT NULL,
    `intervalMinutes` INTEGER NULL,
    `timeOfDay` VARCHAR(5) NULL,
    `weekdays` VARCHAR(20) NULL,
    `timeZone` VARCHAR(64) NOT NULL,
    `nextRunAt` DATETIME(3) NULL,
    `lastRunAt` DATETIME(3) NULL,
    `failures` INTEGER NOT NULL DEFAULT 0,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `AiSchedule_ownerUserId_active_nextRunAt_idx`(`ownerUserId`, `active`, `nextRunAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `test`.`AiAgentProfile` (
    `agentId` VARCHAR(191) NOT NULL,
    `displayName` VARCHAR(60) NULL,
    `avatar` VARCHAR(40) NULL,
    `gender` VARCHAR(8) NULL,
    `genderLockedAt` DATETIME(3) NULL,
    `genderChangeRequestedAt` DATETIME(3) NULL,
    `quietMode` BOOLEAN NOT NULL DEFAULT false,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`agentId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Check: all three should be listed.
SHOW TABLES FROM `test` LIKE 'AiAttachment';
SHOW TABLES FROM `test` LIKE 'AiSchedule';
SHOW TABLES FROM `test` LIKE 'AiAgentProfile';
