import type { FindingCode, Severity } from '@payeeproof/shared-types';

/**
 * The fraud engine. A pure function with no I/O so it is fully unit-testable;
 * all the chain and database reads happen in the screening worker (B7).
 */

export interface ScreeningInput {
  invoice: {
    id: string;
    invoiceNumber: string | null;
    amountMinor: bigint | null;
    currency: string | null;
    beneficiary: string | null;
    docSha256: string;
    ambiguousAddresses?: string[];
  };
  supplier: {
    supplierId: string;
    legalName: string;
    status: 'PENDING' | 'ACTIVE' | 'SUSPENDED';
    payoutDestination: string;
    lastChangeAt: Date | null;
  } | null;
  policy: {
    maxAmountMinor: bigint;
    allowedCurrencies: string[];
    cooldownSecs: number;
  };
  /** Set when invoice_registry already holds this invoice_hash. */
  duplicateOnChain: boolean;
  /** Set when another DB invoice shares this docSha256. */
  duplicateInDb: boolean;
  /** Set when another upload is the same invoice, even if its file differs. */
  sameInvoiceInDb?: boolean;
  /** Set when an invoice with this supplier and number was already paid. */
  numberAlreadyPaid?: boolean;
  now: Date;
}

export interface Finding {
  code: FindingCode;
  severity: Severity;
  expected: string;
  observed: string;
  detail: string;
}

export function screen(input: ScreeningInput): Finding[] {
  const f: Finding[] = [];
  const { invoice, supplier, policy } = input;

  // 1 ── UNREGISTERED_SUPPLIER
  if (!supplier || supplier.status === 'PENDING') {
    f.push({
      code: 'UNREGISTERED_SUPPLIER',
      severity: 'BLOCK',
      expected: 'a supplier registered in PAYEEPROOF',
      observed: supplier ? 'a supplier without a signing key' : 'no matching supplier record',
      detail: supplier
        ? `${supplier.legalName} is not registered on-chain yet. Add its signing key first.`
        : 'This invoice could not be matched to a registered supplier. ' +
          'Register the supplier and bind its ML-DSA key before paying anything.',
    });
    return f; // nothing else is meaningful without a supplier
  }

  // 2 ── SUPPLIER_SUSPENDED
  if (supplier.status === 'SUSPENDED') {
    f.push({
      code: 'SUPPLIER_SUSPENDED',
      severity: 'BLOCK',
      expected: 'ACTIVE',
      observed: 'SUSPENDED',
      detail: `${supplier.legalName} is suspended. Payments are frozen until an administrator reactivates it.`,
    });
  }

  // 3 ── BENEFICIARY_MISMATCH  ← the headline finding
  if (!invoice.beneficiary) {
    f.push({
      code: 'BENEFICIARY_MISMATCH',
      severity: 'BLOCK',
      expected: supplier.payoutDestination,
      observed: 'no Stellar address found on the document',
      detail:
        'No payout address could be read from this invoice. PAYEEPROOF will not ' +
        'infer a destination.',
    });
  } else if (invoice.beneficiary !== supplier.payoutDestination) {
    f.push({
      code: 'BENEFICIARY_MISMATCH',
      severity: 'BLOCK',
      expected: supplier.payoutDestination,
      observed: invoice.beneficiary,
      detail:
        `This invoice asks to be paid to an address ${supplier.legalName} has never ` +
        'authorised. The registered payout address is unchanged and no signed ' +
        'destination change is pending. Paying this invoice would send funds to a ' +
        'third party.',
    });
  }

  // 4 ── AMOUNT_OVER_POLICY
  if (invoice.amountMinor === null) {
    f.push({
      code: 'AMOUNT_OVER_POLICY',
      severity: 'BLOCK',
      expected: `<= ${policy.maxAmountMinor}`,
      observed: 'no amount could be read',
      detail: 'The total payable could not be extracted from this document.',
    });
  } else if (invoice.amountMinor > policy.maxAmountMinor) {
    f.push({
      code: 'AMOUNT_OVER_POLICY',
      severity: 'BLOCK',
      expected: `<= ${policy.maxAmountMinor}`,
      observed: String(invoice.amountMinor),
      detail:
        `The invoice total exceeds the approved ceiling for ${supplier.legalName}. ` +
        'Raise the policy limit deliberately, or split the invoice.',
    });
  }

  // 5 ── CURRENCY_MISMATCH
  if (invoice.currency && !policy.allowedCurrencies.includes(invoice.currency)) {
    f.push({
      code: 'CURRENCY_MISMATCH',
      severity: 'BLOCK',
      expected: policy.allowedCurrencies.join(', '),
      observed: invoice.currency,
      detail: `${invoice.currency} is not a permitted settlement currency for this supplier.`,
    });
  }

  // 6 ── DUPLICATE_INVOICE
  if (input.numberAlreadyPaid) {
    f.push({
      code: 'DUPLICATE_INVOICE',
      severity: 'BLOCK',
      expected: 'an invoice number that was not paid before',
      observed: `${invoice.invoiceNumber} is already paid`,
      detail:
        'An invoice from this supplier with the same number was already paid. ' +
        'Paying this copy would pay it twice.',
    });
  } else if (input.sameInvoiceInDb && !input.duplicateOnChain) {
    f.push({
      code: 'DUPLICATE_INVOICE',
      severity: 'BLOCK',
      expected: 'a first-time submission',
      observed: 'the same invoice was already uploaded',
      detail:
        'Another upload has the same supplier, number, amount, payout address and due date. ' +
        'Use that one, so the invoice is not paid twice.',
    });
  } else if (input.duplicateOnChain || input.duplicateInDb) {
    f.push({
      code: 'DUPLICATE_INVOICE',
      severity: input.duplicateOnChain ? 'BLOCK' : 'WARN',
      expected: 'a first-time submission',
      observed: input.duplicateOnChain
        ? 'this invoice hash already exists on-chain'
        : 'an identical document was already uploaded',
      detail: input.duplicateOnChain
        ? 'The invoice registry already holds this exact invoice. It may already have been paid.'
        : 'The same file has been uploaded before. Confirm this is not a double submission.',
    });
  }

  // 7 ── DESTINATION_RECENTLY_CHANGED
  //
  // WARN, not BLOCK: a signed, approved destination change is legitimate by
  // construction, and blocking it would make the feature useless. But
  // "supplier changed their bank details last week and here is an urgent
  // invoice" is the actual pattern in every real invoice-fraud case study, so
  // WARN plus a forced typed confirmation is the honest control.
  if (supplier.lastChangeAt) {
    const ageSecs = (input.now.getTime() - supplier.lastChangeAt.getTime()) / 1000;
    if (ageSecs < policy.cooldownSecs) {
      f.push({
        code: 'DESTINATION_RECENTLY_CHANGED',
        severity: 'WARN',
        expected: `no address change in the last ${duration(policy.cooldownSecs)}`,
        observed: ageSecs < 60 ? 'changed moments ago' : `changed ${duration(ageSecs)} ago`,
        detail:
          `${supplier.legalName}'s payout address was changed very recently. ` +
          'This is the classic shape of a compromised-supplier attack even when the ' +
          'change was properly signed. Confirm out of band before releasing funds.',
      });
    }
  }

  // bonus signal, INFO only
  if ((invoice.ambiguousAddresses?.length ?? 0) > 1) {
    f.push({
      code: 'BENEFICIARY_MISMATCH',
      severity: 'INFO',
      expected: 'exactly one payout address on the document',
      observed: `${invoice.ambiguousAddresses!.length} addresses found`,
      detail:
        'This document contains more than one Stellar address. Extraction picked none automatically.',
    });
  }

  return f;
}

/** 5400 -> "2 hours", 600 -> "10 minutes" */
function duration(secs: number): string {
  const [n, unit] = secs < 3600 ? [Math.round(secs / 60), 'minute'] : [Math.round(secs / 3600), 'hour'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

export function statusFromFindings(f: Finding[]): 'VERIFIED' | 'BLOCKED' {
  return f.some((x) => x.severity === 'BLOCK') ? 'BLOCKED' : 'VERIFIED';
}
