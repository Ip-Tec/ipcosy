-- People in AI threads: invite links and guests. Adds two tables; changes no existing table.

-- CreateTable
CREATE TABLE `AiThreadInvite` (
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

-- CreateTable
CREATE TABLE `AiThreadGuest` (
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

-- AddForeignKey
ALTER TABLE `AiThreadInvite` ADD CONSTRAINT `AiThreadInvite_threadId_fkey` FOREIGN KEY (`threadId`) REFERENCES `AiThread`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AiThreadGuest` ADD CONSTRAINT `AiThreadGuest_inviteId_fkey` FOREIGN KEY (`inviteId`) REFERENCES `AiThreadInvite`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
