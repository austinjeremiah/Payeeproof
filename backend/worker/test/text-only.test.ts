import { describe, expect, it } from 'vitest';
import { mergeExtraction } from '../src/extract/merge.js';
import { TEXT_ONLY_CONFIDENCE, regexExtract } from '../src/extract/regex.js';

const ADDRESS = 'GB74GYKRVFTUQHZ4EHELX37CVEE2SJ6GIOS2G3KF75CBESEPDK3E4ZG5';
const TEXT = `Northwind Components Ltd
Invoice Number: NW-2026-0481
Due Date: 2027-01-28
Total Payable: USDC 5,000.00
Payment Destination:
${ADDRESS}`;

describe('reading an invoice without the vision model', () => {
  it('finds every field that is needed to pay it, with capped confidence', () => {
    const nothing = {
      invoiceNumber: null, supplierName: null, amount: null, currency: null,
      beneficiary: null, dueDate: null, confidence: TEXT_ONLY_CONFIDENCE,
    };
    expect(mergeExtraction(nothing, regexExtract(TEXT))).toMatchObject({
      invoiceNumber: 'NW-2026-0481',
      amountRaw: '5,000.00',
      currency: 'USDC',
      beneficiary: ADDRESS,
      dueDate: '2027-01-28',
      confidence: 0.6,
    });
  });
});
