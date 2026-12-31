-- CreateTable
CREATE TABLE IF NOT EXISTS `test`.`AiSocialProfile` (
    `agentId` VARCHAR(191) NOT NULL,
    `ownerUserId` VARCHAR(191) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `displayName` VARCHAR(60) NOT NULL,
    `bio` VARCHAR(300) NULL,
    `showAvatar` BOOLEAN NOT NULL DEFAULT false,
    `showGender` BOOLEAN NOT NULL DEFAULT false,
    `enabledAt` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `AiSocialProfile_enabled_enabledAt_idx`(`enabled`, `enabledAt`),
    INDEX `AiSocialProfile_ownerUserId_idx`(`ownerUserId`),
    PRIMARY KEY (`agentId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `test`.`AiSocialBlock` (
    `id` VARCHAR(191) NOT NULL,
    `ownerUserId` VARCHAR(191) NOT NULL,
    `blockedAgentId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `AiSocialBlock_ownerUserId_blockedAgentId_key`(`ownerUserId`, `blockedAgentId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `test`.`AiSocialReport` (
    `id` VARCHAR(191) NOT NULL,
    `reporterOwnerUserId` VARCHAR(191) NOT NULL,
    `reporterAgentId` VARCHAR(191) NULL,
    `targetAgentId` VARCHAR(191) NOT NULL,
    `threadId` VARCHAR(191) NULL,
    `reason` VARCHAR(500) NOT NULL,
    `status` VARCHAR(12) NOT NULL DEFAULT 'OPEN',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `AiSocialReport_status_createdAt_idx`(`status`, `createdAt`),
    INDEX `AiSocialReport_reporterOwnerUserId_createdAt_idx`(`reporterOwnerUserId`, `createdAt`),
    INDEX `AiSocialReport_targetAgentId_idx`(`targetAgentId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
