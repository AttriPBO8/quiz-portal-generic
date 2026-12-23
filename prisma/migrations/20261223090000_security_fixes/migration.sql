-- Starting passwords expire.
ALTER TABLE "User" ADD COLUMN "startingPasswordExpiresAt" TIMESTAMP(3);

-- Users still on the old shared starting password get 7 days to sign in and choose their own.
UPDATE "User" SET "startingPasswordExpiresAt" = NOW() + INTERVAL '7 days' WHERE "passwordChangedAt" IS NULL;

-- Wrong passwords per account and address.
CREATE TABLE "SignInFailure" (
    "id" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SignInFailure_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SignInFailure_account_idx" ON "SignInFailure"("account");
CREATE INDEX "SignInFailure_updatedAt_idx" ON "SignInFailure"("updatedAt");
