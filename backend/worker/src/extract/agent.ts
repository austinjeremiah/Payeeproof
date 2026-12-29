import { openai } from '@ai-sdk/openai';
import { Agent } from '@mastra/core/agent';
import { z } from 'zod';

/**
 * Invoice field extraction, as a Mastra agent over an OpenAI vision model.
 *
 * The model reads the RENDERED PAGE, not just a text dump. Layout carries
 * meaning on an invoice — which figure is the total rather than a line item,
 * which address is the remittance destination rather than a registered office
 * — and that is exactly what a flat text extraction throws away.
 *
 * The text layer is sent alongside the image because PyMuPDF reproduces a
 * 56-character strkey perfectly, while a vision model can drop or transpose a
 * character in a long random string. Image for structure, text for exactness.
 */

const DEFAULT_MODEL = 'gpt-4o-mini';

export const ExtractedInvoice = z.object({
  invoiceNumber: z.string().nullable().describe('as printed, e.g. NW-2026-0481'),
  supplierName: z.string().nullable().describe('the legal entity issuing the invoice'),
  amount: z.string().nullable().describe('TOTAL PAYABLE as printed, e.g. "5,000.00"'),
  currency: z.string().nullable().describe('USD, EUR, USDC or EURC'),
  beneficiary: z
    .string()
    .nullable()
    .describe('Stellar payout address: 56 chars, starts with G or C. null if absent'),
  dueDate: z.string().nullable().describe('ISO 8601 date, e.g. 2027-01-28'),
  confidence: z.number().min(0).max(1).describe('your own honest estimate'),
});

export type ExtractedInvoice = z.infer<typeof ExtractedInvoice>;

const INSTRUCTIONS = `You extract payment-critical fields from supplier invoices.

You are given a rendered image of the invoice and the text extracted from it.
Use the image to understand layout and which value plays which role; use the
text when you need a character-exact string.

Rules:
- "amount" is the TOTAL PAYABLE, never a subtotal, a line item or a tax figure.
- "beneficiary" must be a Stellar public key (G...) or contract (C...), exactly
  56 characters. If the document gives an IBAN, a bank account number, or
  anything that is not a Stellar address, return null.
- Prefer the address explicitly labelled as the payment, remittance or
  settlement destination over any other address on the page.
- Never invent a value. null is always better than a guess, and a wrong payout
  address is the single most damaging error you can make here.
- Set confidence honestly: low if the document is ambiguous or you had to
  choose between several candidate addresses or totals.`;

let agent: Agent | null = null;

function invoiceAgent(): Agent {
  if (agent) return agent;
  const model = process.env.LLM_MODEL || DEFAULT_MODEL;
  agent = new Agent({
    id: 'invoice-extractor',
    name: 'invoice-extractor',
    instructions: INSTRUCTIONS,
    model: openai(model),
  });
  return agent;
}

export interface VisionInput {
  text: string;
  pageImages: string[]; // base64 PNG
}

/**
 * Run the extraction. Throws if the model is unreachable or misconfigured —
 * the LLM is a required part of this pipeline, not a best-effort extra, so a
 * failure must surface rather than silently degrade.
 */
export async function extractWithVision(input: VisionInput): Promise<ExtractedInvoice> {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error(
      'OPENAI_API_KEY is not set — invoice extraction needs the vision model. ' +
        'Put your OpenAI key in .env as LLM_API_KEY (it is exported as OPENAI_API_KEY).',
    );
  }

  const content: Array<
    { type: 'text'; text: string } | { type: 'image'; image: string }
  > = [
    {
      type: 'text',
      text:
        'Extract the payment-critical fields from this invoice.\n\n' +
        '--- text layer ---\n' +
        input.text.slice(0, 20_000),
    },
  ];

  for (const b64 of input.pageImages.slice(0, 2)) {
    content.push({ type: 'image', image: `data:image/png;base64,${b64}` });
  }

  const result = await invoiceAgent().generate([{ role: 'user', content }], {
    structuredOutput: { schema: ExtractedInvoice },
  });

  return ExtractedInvoice.parse(result.object);
}
