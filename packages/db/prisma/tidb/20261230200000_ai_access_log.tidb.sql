-- CreateTable
CREATE TABLE IF NOT EXISTS `test`.`AiAccessLog` (
    `id` VARCHAR(191) NOT NULL,
    `ownerUserId` VARCHAR(191) NOT NULL,
    `agentId` VARCHAR(191) NOT NULL,
    `tokenId` VARCHAR(191) NULL,
    `action` VARCHAR(40) NOT NULL,
    `clientKey` VARCHAR(64) NOT NULL,
    `clientLabel` VARCHAR(160) NOT NULL,
    `ip` VARCHAR(64) NULL,
    `newClient` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `AiAccessLog_agentId_clientKey_idx`(`agentId`, `clientKey`),
    INDEX `AiAccessLog_ownerUserId_createdAt_idx`(`ownerUserId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
