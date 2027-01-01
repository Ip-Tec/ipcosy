-- CreateTable
CREATE TABLE `UserChatPushPrefs` (
    `userId` VARCHAR(191) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `dms` BOOLEAN NOT NULL DEFAULT true,
    `groupMode` VARCHAR(10) NOT NULL DEFAULT 'mentions',
    `preview` BOOLEAN NOT NULL DEFAULT true,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ChatPushCooldown` (
    `userId` VARCHAR(191) NOT NULL,
    `chatId` VARCHAR(191) NOT NULL,
    `lastPushAt` DATETIME(3) NOT NULL,

    INDEX `ChatPushCooldown_chatId_idx`(`chatId`),
    PRIMARY KEY (`userId`, `chatId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
