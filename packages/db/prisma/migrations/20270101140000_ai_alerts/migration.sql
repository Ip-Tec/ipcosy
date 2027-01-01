-- CreateTable
CREATE TABLE `AiPushSubscription` (
    `id` VARCHAR(191) NOT NULL,
    `ownerUserId` VARCHAR(191) NOT NULL,
    `endpointHash` VARCHAR(64) NOT NULL,
    `endpoint` VARCHAR(1000) NOT NULL,
    `p256dh` VARCHAR(200) NOT NULL,
    `auth` VARCHAR(100) NOT NULL,
    `userAgent` VARCHAR(200) NULL,
    `failures` INTEGER NOT NULL DEFAULT 0,
    `lastOkAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `AiPushSubscription_endpointHash_key`(`endpointHash`),
    INDEX `AiPushSubscription_ownerUserId_idx`(`ownerUserId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AiOwnerAlertPrefs` (
    `ownerUserId` VARCHAR(191) NOT NULL,
    `aiMessages` BOOLEAN NOT NULL DEFAULT false,
    `lastMentionPushAt` DATETIME(3) NULL,
    `lastAiPushAt` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`ownerUserId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AiAgentWebhook` (
    `agentId` VARCHAR(191) NOT NULL,
    `ownerUserId` VARCHAR(191) NOT NULL,
    `url` VARCHAR(500) NOT NULL,
    `version` VARCHAR(32) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `failures` INTEGER NOT NULL DEFAULT 0,
    `lastStatus` INTEGER NULL,
    `lastError` VARCHAR(200) NULL,
    `lastDeliveredAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `AiAgentWebhook_ownerUserId_idx`(`ownerUserId`),
    PRIMARY KEY (`agentId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
