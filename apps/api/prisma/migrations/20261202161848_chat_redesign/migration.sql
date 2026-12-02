-- CreateEnum
CREATE TYPE "DesignMode" AS ENUM ('GENERATE', 'UPLOAD', 'TEXT');

-- CreateEnum
CREATE TYPE "PurposeCategory" AS ENUM ('GIFT', 'EVENT', 'PERSONAL', 'BUSINESS');

-- CreateEnum
CREATE TYPE "ImageKind" AS ENUM ('PERSON', 'ANIMAL', 'LOGO', 'OTHER');

-- AlterEnum
ALTER TYPE "AssetKind" ADD VALUE 'PRINT';

-- AlterTable
ALTER TABLE "design_projects" ADD COLUMN     "imageKind" "ImageKind",
ADD COLUMN     "mode" "DesignMode",
ADD COLUMN     "purpose" TEXT,
ADD COLUMN     "purposeCategory" "PurposeCategory";

-- AlterTable
ALTER TABLE "design_versions" ADD COLUMN     "printAssetId" TEXT,
ADD COLUMN     "textLayers" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "upgradeStyle" TEXT;

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "upgradeRoundId" TEXT;

-- CreateTable
CREATE TABLE "upgrade_rounds" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "baseVersionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "upgrade_rounds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "upgrade_previews" (
    "id" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "style" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "artworkAssetId" TEXT NOT NULL,
    "mockupAssetId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "upgrade_previews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "upgrade_rounds_projectId_idx" ON "upgrade_rounds"("projectId");

-- CreateIndex
CREATE INDEX "upgrade_previews_roundId_idx" ON "upgrade_previews"("roundId");

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_upgradeRoundId_fkey" FOREIGN KEY ("upgradeRoundId") REFERENCES "upgrade_rounds"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_versions" ADD CONSTRAINT "design_versions_printAssetId_fkey" FOREIGN KEY ("printAssetId") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "upgrade_rounds" ADD CONSTRAINT "upgrade_rounds_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "design_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "upgrade_rounds" ADD CONSTRAINT "upgrade_rounds_baseVersionId_fkey" FOREIGN KEY ("baseVersionId") REFERENCES "design_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "upgrade_previews" ADD CONSTRAINT "upgrade_previews_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "upgrade_rounds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "upgrade_previews" ADD CONSTRAINT "upgrade_previews_artworkAssetId_fkey" FOREIGN KEY ("artworkAssetId") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "upgrade_previews" ADD CONSTRAINT "upgrade_previews_mockupAssetId_fkey" FOREIGN KEY ("mockupAssetId") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
