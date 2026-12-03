-- AlterTable
ALTER TABLE "Shop" ADD COLUMN     "hmacSecret" TEXT;

-- CreateTable
CREATE TABLE "InputList" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "entries" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InputList_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UnlockEvent" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "gateId" TEXT,
    "conditionUid" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "value" TEXT,
    "customerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UnlockEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InputList_shopId_idx" ON "InputList"("shopId");

-- CreateIndex
CREATE INDEX "UnlockEvent_shopId_createdAt_idx" ON "UnlockEvent"("shopId", "createdAt");

-- CreateIndex
CREATE INDEX "UnlockEvent_shopId_customerId_idx" ON "UnlockEvent"("shopId", "customerId");

-- AddForeignKey
ALTER TABLE "InputList" ADD CONSTRAINT "InputList_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnlockEvent" ADD CONSTRAINT "UnlockEvent_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

