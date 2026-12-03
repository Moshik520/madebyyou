-- AlterTable
ALTER TABLE "upgrade_previews" ADD COLUMN     "textLayers" JSONB NOT NULL DEFAULT '[]';
