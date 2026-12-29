-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "autopilotDecidedAt" TIMESTAMP(3),
ADD COLUMN     "autopilotOutcome" TEXT,
ADD COLUMN     "autopilotReason" TEXT;

-- CreateTable
CREATE TABLE "AutopilotPolicy" (
    "id" TEXT NOT NULL,
    "supplierDbId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "maxAmountMinor" BIGINT NOT NULL,
    "allowedCurrencies" TEXT[],
    "expiresAt" TIMESTAMP(3),
    "grantedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AutopilotPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AutopilotPolicy_supplierDbId_key" ON "AutopilotPolicy"("supplierDbId");

-- AddForeignKey
ALTER TABLE "AutopilotPolicy" ADD CONSTRAINT "AutopilotPolicy_supplierDbId_fkey" FOREIGN KEY ("supplierDbId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
