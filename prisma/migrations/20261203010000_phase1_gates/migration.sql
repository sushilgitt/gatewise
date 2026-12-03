-- AlterTable
ALTER TABLE "Shop" ADD COLUMN     "validationId" TEXT;

-- CreateTable
CREATE TABLE "Gate" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "resources" JSONB NOT NULL DEFAULT '[]',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "hideFromLists" BOOLEAN NOT NULL DEFAULT false,
    "hideNavLinks" BOOLEAN NOT NULL DEFAULT false,
    "deniedAction" TEXT NOT NULL DEFAULT 'login',
    "deniedMessage" TEXT,
    "redirectUrl" TEXT,
    "storeExceptions" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Gate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccessRule" (
    "id" TEXT NOT NULL,
    "gateId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AccessRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Condition" (
    "id" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "type" TEXT NOT NULL,
    "params" JSONB NOT NULL DEFAULT '{}',
    "inverted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Condition_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Gate_shopId_idx" ON "Gate"("shopId");

-- CreateIndex
CREATE INDEX "AccessRule_gateId_idx" ON "AccessRule"("gateId");

-- CreateIndex
CREATE INDEX "Condition_ruleId_idx" ON "Condition"("ruleId");

-- AddForeignKey
ALTER TABLE "Gate" ADD CONSTRAINT "Gate_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccessRule" ADD CONSTRAINT "AccessRule_gateId_fkey" FOREIGN KEY ("gateId") REFERENCES "Gate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Condition" ADD CONSTRAINT "Condition_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "AccessRule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

