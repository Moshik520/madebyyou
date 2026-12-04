-- Every caller the admin has not approved now shares the budget, not only
-- anonymous sessions, so the flag on each spend row is renamed to say that.
ALTER TABLE "ai_spend" RENAME COLUMN "guest" TO "sharedBudget";
ALTER INDEX "ai_spend_guest_createdAt_idx" RENAME TO "ai_spend_sharedBudget_createdAt_idx";

-- Anonymous sessions no longer carry approval: they are held to the shared budget.
UPDATE "users" SET "aiAccess" = false WHERE "isGuest";
