-- CreateTable
CREATE TABLE "GateStat" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "gateId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "denied" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "GateStat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportJob" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "total" INTEGER NOT NULL DEFAULT 0,
    "processed" INTEGER NOT NULL DEFAULT 0,
    "imported" INTEGER NOT NULL DEFAULT 0,
    "rows" JSONB NOT NULL DEFAULT '[]',
    "errors" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ImportJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GateStat_shopId_day_idx" ON "GateStat"("shopId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "GateStat_shopId_gateId_day_key" ON "GateStat"("shopId", "gateId", "day");

-- CreateIndex
CREATE INDEX "ImportJob_shopId_createdAt_idx" ON "ImportJob"("shopId", "createdAt");

-- AddForeignKey
ALTER TABLE "GateStat" ADD CONSTRAINT "GateStat_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportJob" ADD CONSTRAINT "ImportJob_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

