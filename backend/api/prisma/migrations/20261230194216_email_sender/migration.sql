-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "senderNote" TEXT,
ADD COLUMN     "senderVerified" BOOLEAN;

-- AlterTable
ALTER TABLE "Supplier" ADD COLUMN     "contactEmail" TEXT;
