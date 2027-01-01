-- CreateTable
CREATE TABLE `AiScoreAward` (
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
