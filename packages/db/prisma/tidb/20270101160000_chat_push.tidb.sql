-- TiDB Cloud SQL editor version of migration 20270101160000_chat_push.
-- The editor ignores USE, so every table is written as `test`.<table>.
-- Safe to run more than once. Adds two tables; changes no existing table.
-- Run it before merging feature/people-chat-push. (If it runs later, chat alerts simply stay off until it does.)

CREATE TABLE IF NOT EXISTS `test`.`UserChatPushPrefs` (
    `userId` VARCHAR(191) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `dms` BOOLEAN NOT NULL DEFAULT true,
    `groupMode` VARCHAR(10) NOT NULL DEFAULT 'mentions',
    `preview` BOOLEAN NOT NULL DEFAULT true,
    `updatedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `test`.`ChatPushCooldown` (
    `userId` VARCHAR(191) NOT NULL,
    `chatId` VARCHAR(191) NOT NULL,
    `lastPushAt` DATETIME(3) NOT NULL,
    INDEX `ChatPushCooldown_chatId_idx`(`chatId`),
    PRIMARY KEY (`userId`, `chatId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Check: both rows should show.
SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = 'test' AND TABLE_NAME IN ('UserChatPushPrefs', 'ChatPushCooldown');
