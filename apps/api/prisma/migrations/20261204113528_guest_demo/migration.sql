-- AlterTable
ALTER TABLE "users" ADD COLUMN     "isGuest" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "signupRef" TEXT;

-- CreateTable
CREATE TABLE "ai_spend" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "guest" BOOLEAN NOT NULL,
    "label" TEXT NOT NULL,
    "costMicros" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_spend_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_spend_guest_createdAt_idx" ON "ai_spend"("guest", "createdAt");

-- CreateIndex
CREATE INDEX "users_isGuest_createdAt_idx" ON "users"("isGuest", "createdAt");

-- AddForeignKey
ALTER TABLE "ai_spend" ADD CONSTRAINT "ai_spend_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
