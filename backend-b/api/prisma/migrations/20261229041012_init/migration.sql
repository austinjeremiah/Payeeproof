-- CreateEnum
CREATE TYPE "SupplierStatus" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('UPLOADED', 'EXTRACTED', 'EXTRACTION_FAILED', 'VERIFIED', 'BLOCKED', 'APPROVED', 'SETTLED', 'SETTLEMENT_FAILED');

-- CreateEnum
CREATE TYPE "FindingCode" AS ENUM ('BENEFICIARY_MISMATCH', 'UNREGISTERED_SUPPLIER', 'AMOUNT_OVER_POLICY', 'DUPLICATE_INVOICE', 'SUPPLIER_SUSPENDED', 'DESTINATION_RECENTLY_CHANGED', 'CURRENCY_MISMATCH');

-- CreateEnum
CREATE TYPE "Severity" AS ENUM ('BLOCK', 'WARN', 'INFO');

-- CreateTable
CREATE TABLE "Supplier" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "legalName" TEXT NOT NULL,
    "taxId" TEXT NOT NULL,
    "payoutDestination" TEXT NOT NULL,
    "mldsaPublicKey" TEXT,
    "mldsaSeedRef" TEXT,
    "status" "SupplierStatus" NOT NULL DEFAULT 'PENDING',
    "metadataHash" TEXT NOT NULL,
    "nonce" BIGINT NOT NULL DEFAULT 0,
    "lastChangeAt" TIMESTAMP(3),
    "onChain" BOOLEAN NOT NULL DEFAULT false,
    "registerTxHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Policy" (
    "id" TEXT NOT NULL,
    "supplierDbId" TEXT NOT NULL,
    "maxAmountMinor" BIGINT NOT NULL,
    "allowedCurrencies" TEXT[],
    "cooldownSecs" INTEGER NOT NULL DEFAULT 3600,
    "policyHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Policy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DestinationChange" (
    "id" TEXT NOT NULL,
    "supplierDbId" TEXT NOT NULL,
    "oldDestination" TEXT NOT NULL,
    "newDestination" TEXT NOT NULL,
    "nonce" BIGINT NOT NULL,
    "signature" TEXT NOT NULL,
    "requestTxHash" TEXT,
    "approveTxHash" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DestinationChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" TEXT NOT NULL,
    "invoiceHash" TEXT,
    "supplierDbId" TEXT,
    "supplierId" TEXT,
    "invoiceNumber" TEXT,
    "amountMinor" BIGINT,
    "currency" TEXT,
    "beneficiary" TEXT,
    "dueDate" TIMESTAMP(3),
    "docSha256" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'UPLOADED',
    "verdictId" TEXT,
    "submitTxHash" TEXT,
    "settlementTxHash" TEXT,
    "settledAmount" BIGINT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Extraction" (
    "id" TEXT NOT NULL,
    "invoiceDbId" TEXT NOT NULL,
    "invoiceNumber" TEXT,
    "supplierNameRaw" TEXT,
    "amountRaw" TEXT,
    "amountMinor" BIGINT,
    "currency" TEXT,
    "beneficiary" TEXT,
    "dueDate" TIMESTAMP(3),
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "engine" TEXT NOT NULL,
    "rawText" TEXT,
    "llmResponse" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Extraction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FraudFinding" (
    "id" TEXT NOT NULL,
    "invoiceDbId" TEXT NOT NULL,
    "code" "FindingCode" NOT NULL,
    "severity" "Severity" NOT NULL,
    "expected" TEXT NOT NULL,
    "observed" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FraudFinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEntry" (
    "id" TEXT NOT NULL,
    "invoiceDbId" TEXT,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "detail" JSONB,
    "txHash" TEXT,
    "ledger" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentPayment" (
    "id" TEXT NOT NULL,
    "protocol" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "payer" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "txHash" TEXT,
    "receipt" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreasuryEvent" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "txHash" TEXT,
    "meta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TreasuryEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_supplierId_key" ON "Supplier"("supplierId");

-- CreateIndex
CREATE INDEX "Supplier_legalName_idx" ON "Supplier"("legalName");

-- CreateIndex
CREATE INDEX "Supplier_status_idx" ON "Supplier"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Policy_supplierDbId_key" ON "Policy"("supplierDbId");

-- CreateIndex
CREATE INDEX "DestinationChange_supplierDbId_createdAt_idx" ON "DestinationChange"("supplierDbId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_invoiceHash_key" ON "Invoice"("invoiceHash");

-- CreateIndex
CREATE INDEX "Invoice_status_idx" ON "Invoice"("status");

-- CreateIndex
CREATE INDEX "Invoice_supplierId_idx" ON "Invoice"("supplierId");

-- CreateIndex
CREATE INDEX "Invoice_docSha256_idx" ON "Invoice"("docSha256");

-- CreateIndex
CREATE UNIQUE INDEX "Extraction_invoiceDbId_key" ON "Extraction"("invoiceDbId");

-- CreateIndex
CREATE INDEX "FraudFinding_invoiceDbId_idx" ON "FraudFinding"("invoiceDbId");

-- CreateIndex
CREATE INDEX "FraudFinding_code_idx" ON "FraudFinding"("code");

-- CreateIndex
CREATE INDEX "AuditEntry_invoiceDbId_createdAt_idx" ON "AuditEntry"("invoiceDbId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditEntry_action_idx" ON "AuditEntry"("action");

-- AddForeignKey
ALTER TABLE "Policy" ADD CONSTRAINT "Policy_supplierDbId_fkey" FOREIGN KEY ("supplierDbId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DestinationChange" ADD CONSTRAINT "DestinationChange_supplierDbId_fkey" FOREIGN KEY ("supplierDbId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_supplierDbId_fkey" FOREIGN KEY ("supplierDbId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Extraction" ADD CONSTRAINT "Extraction_invoiceDbId_fkey" FOREIGN KEY ("invoiceDbId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FraudFinding" ADD CONSTRAINT "FraudFinding_invoiceDbId_fkey" FOREIGN KEY ("invoiceDbId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEntry" ADD CONSTRAINT "AuditEntry_invoiceDbId_fkey" FOREIGN KEY ("invoiceDbId") REFERENCES "Invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;
