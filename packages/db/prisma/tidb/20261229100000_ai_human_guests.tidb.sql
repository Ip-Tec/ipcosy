-- TiDB Cloud SQL editor version of migration 20261229100000_ai_human_guests.
-- The editor ignores USE, so every table is written as `test`.<table>.
-- Safe to run more than once. Adds two tables; changes no existing table.
-- The foreign keys from the Prisma migration are left out here (the app does not
-- rely on them); thread and invite deletes are rare and done by hand.

CREATE TABLE IF NOT EXISTS `test`.`AiThreadInvite` (
    `id` VARCHAR(191) NOT NULL,
    `threadId` VARCHAR(191) NOT NULL,
    `ownerUserId` VARCHAR(191) NOT NULL,
    `keyHash` VARCHAR(64) NOT NULL,
    `label` VARCHAR(80) NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `revokedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `AiThreadInvite_keyHash_key`(`keyHash`),
    INDEX `AiThreadInvite_threadId_idx`(`threadId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `test`.`AiThreadGuest` (
    `id` VARCHAR(191) NOT NULL,
    `inviteId` VARCHAR(191) NOT NULL,
    `threadId` VARCHAR(191) NOT NULL,
    `displayName` VARCHAR(60) NOT NULL,
    `tokenHash` VARCHAR(64) NOT NULL,
    `joinedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `revokedAt` DATETIME(3) NULL,

    UNIQUE INDEX `AiThreadGuest_tokenHash_key`(`tokenHash`),
    INDEX `AiThreadGuest_inviteId_joinedAt_idx`(`inviteId`, `joinedAt`),
    INDEX `AiThreadGuest_threadId_idx`(`threadId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Check: both should be listed.
SHOW TABLES FROM `test` LIKE 'AiThread%';
