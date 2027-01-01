import { openai } from '@ai-sdk/openai';
import { Agent } from '@mastra/core/agent';
import { z } from 'zod';

/**
 * The risk analyst.
 *
 * It answers the question a rule cannot express: "does this invoice look
 * wrong for THIS supplier, right now?" — the judgement a sharp
 * accounts-payable clerk makes and a policy table cannot.
 *
 * Three deliberate design choices:
 *
 *  1. It is NEVER told whether the deterministic checks passed. If it knew,
 *     it would anchor on that answer and stop thinking. It forms an
 *     independent opinion, and decision.ts combines the two.
 *
 *  2. It picks from a CLOSED set of named concerns and must cite evidence for
 *     each. Free text invites a model to narrate — to produce a worry simply
 *     because the field is there to fill. A fixed vocabulary makes its output
 *     auditable, comparable across invoices, and safe to render as a badge.
 *     The risk level is then derived in code from the concerns that survive,
 *     so the model never sets the level directly.
 *
 *     Every code is also one the analyst is GIVEN the material to ground: an
 *     amount it can compare, words it can quote, a page it can look at. A code
 *     we cannot supply evidence for is not a question, it is a prompt to
 *     invent. Two were removed for failing that test — this supplier's usual
 *     payment terms and their usual line items, neither of which we record.
 *     Asked about line items anyway, the model reported that "previous
 *     invoices typically have higher total values with different combinations
 *     of items", having never been shown a line item from any past invoice.
 *
 *     Every concern that is arithmetic is then CHECKED against the numbers,
 *     not taken on trust. This is not hypothetical: asked about a 5,000
 *     invoice from a supplier averaging 5,000, the model raised
 *     AMOUNT_FAR_ABOVE_HISTORY and cited "5,000.00 against an average of
 *     5,000.00" as its evidence — a claim its own evidence refutes. A concern
 *     we can test, we test; the rest are judgement, which is what the model
 *     is actually for.
 *
 *  3. Its only power is to veto. There is no output it can produce that
 *     causes a payment — LOW risk merely declines to object. See
 *     backend/api/src/services/decision.ts for the proof.
 */

const DEFAULT_MODEL = 'gpt-4o-mini';

/**
 * The only concerns the analyst may raise. `needsBaseline` concerns are a
 * comparison against this supplier's past, so they are impossible — and are
 * dropped in code, not merely discouraged in the prompt — when we have no
 * past to compare against. `severe` concerns mean the document itself looks
 * forged, which is the one thing that should stop a payment outright.
 */
/** The numbers a checkable concern is tested against. */
interface Facts {
  amountMinor: bigint | null;
  averageMinor: bigint | null;
  largestMinor: bigint | null;
  daysSincePrevious: number | null;
  /** Typeface families the document is set in. null when it cannot be read. */
  fontFamilies: number | null;
}

type ConcernSpec = {
  needsBaseline: boolean;
  severe: boolean;
  says: string;
  /**
   * Does the arithmetic actually support this claim? `null` means the concern
   * is a judgement we cannot test — the model's real contribution.
   */
  check: ((f: Facts) => boolean) | null;
};

/** An invoice is "far above" its supplier's norm at twice the average. */
const FAR_ABOVE = 2n;
/** Silence long enough that a sudden invoice is worth a second look. */
const DORMANT_DAYS = 90;

const CONCERNS = {
  AMOUNT_FAR_ABOVE_HISTORY: {
    needsBaseline: true,
    severe: false,
    says: 'far more than this supplier normally invoices',
    check: (f) =>
      f.amountMinor !== null &&
      f.averageMinor !== null &&
      f.averageMinor > 0n &&
      f.amountMinor > f.averageMinor * FAR_ABOVE,
  },
  DORMANT_THEN_LARGE: {
    needsBaseline: true,
    severe: false,
    says: 'a long silence from this supplier, then a large invoice',
    check: (f) =>
      f.daysSincePrevious !== null &&
      f.daysSincePrevious >= DORMANT_DAYS &&
      f.amountMinor !== null &&
      f.averageMinor !== null &&
      f.amountMinor > f.averageMinor,
  },
  URGENCY_PRESSURE: {
    needsBaseline: false,
    severe: false,
    says: 'wording that pushes for an unusually fast payment',
    check: null,
  },
  REMITTANCE_BLOCK_INCONSISTENT: {
    needsBaseline: false,
    severe: true,
    says: 'a payment-details block that does not match the rest of the page',
    // The usual evidence offered for this is that the block is set in a
    // different typeface. On a document drawn in one family that is not an
    // observation, and the PDF's own font table settles it without asking
    // the model again. Unknown fonts leave the concern standing: the check
    // can refute the claim, never confirm it.
    check: (f) => f.fontFamilies === null || f.fontFamilies > 1,
  },
  DOCUMENT_ALTERED: {
    needsBaseline: false,
    severe: true,
    says: 'signs the document has been edited after it was issued',
    check: null,
  },
} as const satisfies Record<string, ConcernSpec>;

export type ConcernCode = keyof typeof CONCERNS;

/**
 * The vocabulary, for the UI and for the test that holds the line below:
 * a concern about this supplier's past must be one we can check against
 * numbers we hold, or it is a prompt to invent.
 */
export const CONCERN_CATALOG: ReadonlyArray<{
  code: ConcernCode;
  needsBaseline: boolean;
  severe: boolean;
  says: string;
  checkable: boolean;
}> = (Object.entries(CONCERNS) as [ConcernCode, ConcernSpec][]).map(([code, c]) => ({
  code,
  needsBaseline: c.needsBaseline,
  severe: c.severe,
  says: c.says,
  checkable: c.check !== null,
}));
const CONCERN_CODES = Object.keys(CONCERNS) as [ConcernCode, ...ConcernCode[]];

const Concern = z.object({
  code: z.enum(CONCERN_CODES),
  evidence: z
    .string()
    .describe(
      'The exact thing on the page, or the exact two numbers compared. ' +
        'Not a restatement of the code.',
    ),
});

/** What the model returns. It does NOT choose the risk level. */
const AnalystReply = z.object({
  concerns: z
    .array(Concern)
    .describe('Empty when nothing stands out. That is the common case.'),
  reasoning: z
    .string()
    .describe('Two sentences a finance person would accept, in plain English.'),
});

export const RiskAssessment = z.object({
  risk: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  concerns: z.array(z.object({ code: z.string(), evidence: z.string() })),
  signals: z.array(z.string()),
  reasoning: z.string(),
});
export type RiskAssessment = z.infer<typeof RiskAssessment>;

const CONCERN_HELP = (Object.entries(CONCERNS) as [ConcernCode, (typeof CONCERNS)[ConcernCode]][])
  .map(([code, c]) => `- ${code}: ${c.says}`)
  .join('\n');

const INSTRUCTIONS = `You review supplier invoices for an accounts-payable team
that pays in stablecoins. You are the last judgement before money moves.

You are given the invoice image, the text read from it, and what we know of
this supplier's billing history. Decide whether THIS DOCUMENT looks wrong.

A separate policy engine already checks the registry: payout address, supplier
status, duplicate invoice numbers, cooldowns, amount caps. Do not reproduce
those checks and do not speculate about them. Your job is the judgement a
policy table cannot make: how the document reads, and how its numbers compare
with this supplier's own past.

You have NOT been told which payout address is the correct one for this
supplier, and you cannot work it out from the document. So you cannot know
whether the address on this invoice is right or wrong, and you must never say
that it does or does not match. If the remittance block looks WRONG ON THE
PAGE, say what you can see: a different typeface, letters off the baseline,
spacing that breaks the grid, a box that sits askew. Those are things in the
image. Whether the address is the right one is somebody else's question and it
is already answered.

You may raise ONLY these concerns:

${CONCERN_HELP}

For each one you raise, give evidence: the exact words or feature on the page,
or the exact two numbers you compared. "Amount is 5,000 against an average of
1,200" is evidence. "The amount seems high" is not, and will be discarded.

Raise nothing at all unless it fits one of those codes. Most invoices are
ordinary and the correct answer for them is an empty list. An empty list is a
complete, professional answer — it is not a failure to find something.

These are normal business and are never a concern:
- net-7 to net-90 payment terms, or a due date in the next calendar year
- a first invoice, a thin history, or no history at all
- an amount you have no baseline to compare against
- a payout address you have not seen before, or one that changed recently
- freight, handling, tax or rounding appearing as line items
- anything you merely cannot verify

If we have no billing history for this supplier, the history-based codes are
unavailable to you. Judge the document alone.`;

let agent: Agent | null = null;

function riskAgent(): Agent {
  if (agent) return agent;
  agent = new Agent({
    id: 'invoice-risk-analyst',
    name: 'invoice-risk-analyst',
    instructions: INSTRUCTIONS,
    model: openai(process.env.LLM_MODEL || DEFAULT_MODEL),
  });
  return agent;
}

export interface SupplierHistory {
  legalName: string;
  invoiceCount: number;
  averageAmountMinor: string | null;
  largestAmountMinor: string | null;
  lastInvoiceReceivedAt: string | null;
  usualCurrency: string | null;
}

export interface RiskInput {
  extraction: {
    invoiceNumber: string | null;
    amountRaw: string | null;
    /** Parsed amount, so a checkable concern can be tested against it. */
    amountMinor: string | null;
    currency: string | null;
    dueDate: string | null;
    supplierNameRaw: string | null;
  };
  text: string;
  pageImages: string[];
  /** Every distinct typeface the document draws text in. Empty means unknown. */
  fonts?: string[];
  history: SupplierHistory | null;
}

/** 7 decimals → a human figure, so the model reasons about money not integers. */
const money = (minor: string | null) =>
  minor === null ? 'unknown' : (Number(minor) / 1e7).toFixed(2);

const big = (v: string | null | undefined): bigint | null => {
  if (v === null || v === undefined || v === '') return null;
  try {
    return BigInt(v);
  } catch {
    return null;
  }
};

const DAY_MS = 86_400_000;

/** The numbers behind a checkable concern, drawn from the same data the model saw. */
function factsFrom(input: RiskInput): Facts {
  const h = input.history;
  const prev = h?.lastInvoiceReceivedAt ? Date.parse(h.lastInvoiceReceivedAt) : NaN;
  return {
    amountMinor: big(input.extraction.amountMinor),
    averageMinor: big(h?.averageAmountMinor ?? null),
    largestMinor: big(h?.largestAmountMinor ?? null),
    daysSincePrevious: Number.isNaN(prev)
      ? null
      : Math.floor((Date.now() - prev) / DAY_MS),
    fontFamilies: familyCount(input.fonts),
  };
}

/**
 * How many typeface families the document is set in, or null if unknown.
 *
 * Weights and styles of one family are one typeface to a reader, and a PDF
 * names them separately: Helvetica and Helvetica-Bold are one family set in
 * two weights, not two faces. Counting the names rather than the families
 * would make every ordinary invoice look inconsistent.
 */
function familyCount(fonts: string[] | undefined): number | null {
  if (!fonts || fonts.length === 0) return null;
  const families = new Set(
    fonts.map((f) =>
      f
        .split('+')
        .pop()!
        .replace(/[-,](Bold|Italic|Oblique|Light|Regular|Medium|Semibold|BoldItalic|BoldOblique)$/i, '')
        .trim()
        .toLowerCase(),
    ),
  );
  return families.size;
}

/** We can only compare against a past once there is more than one invoice in it. */
const hasBaseline = (h: SupplierHistory | null) => !!h && h.invoiceCount >= 2;

function historyBlock(h: SupplierHistory | null): string {
  if (!h)
    return (
      'We have no billing history for this supplier. That is not by itself a ' +
      'concern. Judge the document on its own.'
    );
  const lines = [
    `Supplier: ${h.legalName}`,
    `Invoices we have seen from them before this one: ${h.invoiceCount}`,
  ];
  if (hasBaseline(h)) {
    lines.push(
      `Their average invoice: ${money(h.averageAmountMinor)}`,
      `Their largest so far: ${money(h.largestAmountMinor)}`,
      `Currency they normally use: ${h.usualCurrency ?? 'unknown'}`,
      `We received their previous invoice on ${h.lastInvoiceReceivedAt ?? 'an unknown date'}` +
        '. That is when WE received it, not the date printed on it, so do not' +
        " compare it with this invoice's own dates.",
    );
  } else {
    lines.push(
      'That is too little to compare amounts, timing or line items against.',
      'The history-based codes are unavailable for this invoice.',
    );
  }
  return lines.join('\n');
}

/**
 * Take the analyst's raw concerns and keep only the ones that stand up, then
 * derive the risk level from what survives.
 *
 * Separate from the network call on purpose: this is the part that decides
 * whether money can move, so it is tested directly rather than through a
 * model whose answer differs every run.
 */
export function reviewConcerns(
  raw: Array<{ code: ConcernCode; evidence: string }>,
  input: RiskInput,
): { risk: 'LOW' | 'MEDIUM' | 'HIGH'; kept: Array<{ code: ConcernCode; evidence: string }> } {
  // A history comparison with no history behind it is not a judgement, it is a
  // guess. Drop those here rather than trusting the prompt to have held.
  const baseline = hasBaseline(input.history);
  const facts = factsFrom(input);
  const kept = raw.filter((c) => {
    const spec: ConcernSpec = CONCERNS[c.code];
    if (spec.needsBaseline && !baseline) return false;
    // A claim about numbers stands only if the numbers bear it out.
    if (spec.check && !spec.check(facts)) {
      console.warn(`[risk] dropped ${c.code}: the numbers do not support it`);
      return false;
    }
    return true;
  });
  const risk = kept.some((c) => CONCERNS[c.code].severe)
    ? 'HIGH'
    : kept.length > 0
      ? 'MEDIUM'
      : 'LOW';
  return { risk, kept };
}

/** Plain English for a concern, for the audit trail and the UI. */
export const describeConcern = (c: { code: ConcernCode; evidence: string }) =>
  `${CONCERNS[c.code].says}: ${c.evidence}`;

/**
 * Assess the invoice. Throws if the model is unreachable — the caller turns
 * that into HOLD, never into a payment.
 */
export async function assessRisk(input: RiskInput): Promise<RiskAssessment> {
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is not set');

  const content: Array<{ type: 'text'; text: string } | { type: 'image'; image: string }> = [
    {
      type: 'text',
      text: [
        'Review this invoice before we pay it.',
        '',
        '--- what we read from it ---',
        `Invoice number: ${input.extraction.invoiceNumber ?? 'unreadable'}`,
        `Amount: ${input.extraction.amountRaw ?? 'unreadable'} ${input.extraction.currency ?? ''}`,
        `Due date: ${input.extraction.dueDate ?? 'unreadable'}`,
        `Supplier named on it: ${input.extraction.supplierNameRaw ?? 'unreadable'}`,
        '',
        '--- this supplier with us ---',
        historyBlock(input.history),
        '',
        '--- full text of the document ---',
        input.text.slice(0, 12_000),
      ].join('\n'),
    },
  ];
  for (const b64 of input.pageImages.slice(0, 1)) {
    content.push({ type: 'image', image: `data:image/png;base64,${b64}` });
  }

  const result = await riskAgent().generate([{ role: 'user', content }], {
    structuredOutput: { schema: AnalystReply },
  });
  const reply = AnalystReply.parse(result.object);

  const { risk, kept } = reviewConcerns(reply.concerns, input);

  return {
    risk,
    concerns: kept,
    signals: kept.map(describeConcern),
    reasoning:
      kept.length === reply.concerns.length
        ? reply.reasoning
        : kept.length === 0
          ? 'Nothing on the document itself stands out, and we have too little ' +
            'history with this supplier to compare it against.'
          : reply.reasoning,
  };
}
