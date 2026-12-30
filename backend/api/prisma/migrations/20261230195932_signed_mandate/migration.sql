-- AlterTable
ALTER TABLE "AutopilotPolicy" ADD COLUMN     "signature" TEXT,
ADD COLUMN     "signedBy" TEXT,
ADD COLUMN     "termsDigest" TEXT;
