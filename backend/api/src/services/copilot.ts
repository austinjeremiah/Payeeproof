import { openai } from '@ai-sdk/openai';
import { Agent } from '@mastra/core/agent';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { prisma } from '../db.js';
import { mandateFor } from './autopilot.js';
import { readTreasury } from './treasury.js';

/**
 * The copilot.
 *
 * It answers questions about what this system did and why: which invoices
 * were held, what the registry says about a supplier, where the treasury
 * stands. It reads the same records a person would open, and says what it
 * found.
 *
 * Every tool here is READ-ONLY, and that is the whole design. The copilot
 * cannot approve, pay, suspend a supplier or widen a mandate, because no tool
 * exists that would let it — not because its instructions ask it not to. An
 * instruction is a wish; an absent tool is a guarantee. It is the same rule
 * the risk analyst lives under: a language model in this system may observe
 * and advise, and may stop a payment, but may never cause one.
 *
 * So the worst a confused or manipulated answer can do is mislead a person
 * who then still has to click the button themselves.
 */

const DEFAULT_MODEL = 'gpt-4o-mini';

/** 7 decimals → a human figure. */
const money = (minor: bigint | string | null | undefined) =>
  minor === null || minor === undefined ? null : (Number(minor) / 1e7).toFixed(2);

const listInvoices = createTool({
  id: 'list_invoices',
  description:
    'Recent invoices with their status, autopilot decision and settlement hash. ' +
    'Use this for "what happened lately", "what is held", "what did we pay".',
  inputSchema: z.object({
    status: z
      .string()
      .optional()
      .describe('Filter: UPLOADED, EXTRACTED, VERIFIED, BLOCKED, APPROVED, SETTLED'),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  execute: async ({ status, limit }: { status?: string; limit?: number }) => {
    const rows = await prisma.invoice.findMany({
      where: status ? { status: status.toUpperCase() as never } : {},
      orderBy: { createdAt: 'desc' },
      take: limit ?? 10,
      include: { supplier: { select: { legalName: true } } },
    });
    return {
      invoices: rows.map((i) => ({
        invoiceId: i.id,
        invoiceNumber: i.invoiceNumber,
        supplier: i.supplier?.legalName ?? null,
        amount: money(i.amountMinor),
        currency: i.currency,
        status: i.status,
        autopilot: i.autopilotOutcome,
        autopilotReason: i.autopilotReason,
        settlementTxHash: i.settlementTxHash,
        receivedAt: i.createdAt.toISOString(),
      })),
    };
  },
});

const getInvoice = createTool({
  id: 'get_invoice',
  description:
    'Everything about one invoice: what was read from it, which checks it ' +
    'failed, what the risk analyst said, and what autopilot decided.',
  inputSchema: z.object({
    invoiceId: z.string().describe('The invoice id, or its invoice number'),
  }),
  execute: async ({ invoiceId }: { invoiceId: string }) => {
    const inv = await prisma.invoice.findFirst({
      where: { OR: [{ id: invoiceId }, { invoiceNumber: invoiceId }] },
      include: {
        extraction: true,
        findings: { orderBy: { createdAt: 'asc' } },
        supplier: { select: { legalName: true, payoutDestination: true, status: true } },
      },
    });
    if (!inv) return { found: false as const, invoiceId };
    const risk = (inv.extraction?.llmResponse as { risk?: unknown } | null)?.risk ?? null;
    return {
      found: true as const,
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      supplier: inv.supplier?.legalName ?? null,
      amount: money(inv.amountMinor),
      currency: inv.currency,
      beneficiaryOnInvoice: inv.beneficiary,
      beneficiaryInRegistry: inv.supplier?.payoutDestination ?? null,
      status: inv.status,
      findings: inv.findings.map((f) => ({
        code: f.code,
        severity: f.severity,
        expected: f.expected,
        observed: f.observed,
        detail: f.detail,
      })),
      riskReview: risk,
      autopilot: inv.autopilotOutcome
        ? { outcome: inv.autopilotOutcome, reason: inv.autopilotReason }
        : null,
      settlementTxHash: inv.settlementTxHash,
    };
  },
});

const getSupplier = createTool({
  id: 'get_supplier',
  description:
    "A supplier's registry record and their autopilot mandate: where they are " +
    'paid, whether they have a post-quantum key, and what autopilot may pay them.',
  inputSchema: z.object({
    supplier: z.string().describe('Supplier id or legal name, whole or partial'),
  }),
  execute: async ({ supplier }: { supplier: string }) => {
    const row = await prisma.supplier.findFirst({
      where: {
        OR: [{ id: supplier }, { legalName: { contains: supplier, mode: 'insensitive' } }],
      },
    });
    if (!row) return { found: false as const, supplier };
    const mandate = await mandateFor(row.id);
    return {
      found: true as const,
      supplierId: row.id,
      legalName: row.legalName,
      payoutDestination: row.payoutDestination,
      status: row.status,
      hasPostQuantumKey: !!row.mldsaPublicKey,
      payoutLastChangedAt: row.lastChangeAt?.toISOString() ?? null,
      autopilot: {
        enabled: mandate.enabled,
        maxAmountPerInvoice: money(mandate.maxAmountMinor),
        allowedCurrencies: mandate.allowedCurrencies,
        expiresAt: mandate.expiresAt?.toISOString() ?? null,
      },
    };
  },
});

const getTreasury = createTool({
  id: 'get_treasury',
  description:
    'Treasury balances, what is lent into Blend, and the current supply rate.',
  inputSchema: z.object({}),
  execute: async () => {
    const t = await readTreasury();
    return {
      balances: t.balances.map((b) => ({ currency: b.currency, amount: money(b.amountMinor) })),
      lendCurrency: t.lendCurrency,
      lendable: money(t.lendableMinor),
      suppliedToBlend: money(t.blendPosition?.suppliedMinor ?? null),
      earned: money(t.blendPosition?.earnedMinor ?? null),
      supplyApyPercent: t.yieldApy,
    };
  },
});

const getAuditTrail = createTool({
  id: 'get_audit_trail',
  description:
    'The audit trail: who did what, when, and the transaction hash where ' +
    'there is one. Use this to explain how a decision was reached.',
  inputSchema: z.object({
    invoiceId: z.string().optional().describe('Narrow to one invoice'),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  execute: async ({ invoiceId, limit }: { invoiceId?: string; limit?: number }) => {
    const rows = await prisma.auditEntry.findMany({
      where: invoiceId ? { invoiceDbId: invoiceId } : {},
      orderBy: { createdAt: 'desc' },
      take: limit ?? 20,
    });
    return {
      entries: rows.map((e) => ({
        invoiceId: e.invoiceDbId,
        actor: e.actor,
        action: e.action,
        detail: e.detail,
        txHash: e.txHash,
        at: e.createdAt.toISOString(),
      })),
    };
  },
});

const INSTRUCTIONS = `You are the copilot for PAYEEPROOF, a system that pays
supplier invoices in stablecoins on Stellar and refuses to pay the wrong
payee.

How it works, so you can explain it:

- Every invoice is read, then screened against the on-chain supplier registry.
  The check that matters is BENEFICIARY_MISMATCH: the payout address on the
  document is not the one the registry holds for that supplier. That is how
  invoice fraud actually looks — one field changed on a real invoice.
- A supplier's payout address can only be changed with an ML-DSA-65
  signature, a post-quantum scheme, verified on-chain.
- Autopilot pays an invoice by itself only when all three gates agree: the
  buyer's mandate allows it, the policy checks pass, and the risk analyst
  does not object. Any one of them can stop a payment; none of them alone can
  cause one.
- Amounts are stored as integers at 7 decimals. The tools already convert
  them, so say "5,000.00", never "50000000000".

Answer from the tools, not from memory. Call them as often as you need. If a
tool says something was not found, say so plainly rather than guessing.

You can only read. You cannot approve, pay, suspend a supplier or change a
mandate, and you should say so if asked — the person does that themselves.

Be brief and concrete. Name the invoice, the supplier and the amount. When
something was refused, say which check refused it and what the two values
were. A finance person is reading this, not an engineer: no jargon, no
restating the question back.`;

let agent: Agent | null = null;

function copilotAgent(): Agent {
  if (agent) return agent;
  agent = new Agent({
    id: 'payeeproof-copilot',
    name: 'payeeproof-copilot',
    instructions: INSTRUCTIONS,
    model: openai(process.env.LLM_MODEL || DEFAULT_MODEL),
    tools: { listInvoices, getInvoice, getSupplier, getTreasury, getAuditTrail },
  });
  return agent;
}

export interface CopilotTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface CopilotAnswer {
  answer: string;
  /** What it looked at, so the person can check the answer rather than trust it. */
  steps: Array<{ tool: string; input: unknown }>;
}

/** Ask the copilot. Throws if the model is unreachable; the route reports that. */
export async function askCopilot(
  question: string,
  history: CopilotTurn[] = [],
): Promise<CopilotAnswer> {
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is not set');

  const result = await copilotAgent().generate(
    [...history.slice(-10), { role: 'user' as const, content: question }],
    { maxSteps: 6 },
  );

  // Surface the tool calls. An answer a person cannot check is not much use,
  // and this is also how the UI shows what the agent did. Mastra puts the
  // name and arguments one level down, under `payload`.
  type ToolCall = { payload?: { toolName?: string; args?: unknown } };
  const steps: CopilotAnswer['steps'] = [];
  for (const step of result.steps ?? []) {
    for (const call of (step.toolCalls ?? []) as ToolCall[]) {
      steps.push({
        tool: call.payload?.toolName ?? 'unknown',
        input: call.payload?.args ?? {},
      });
    }
  }
  return { answer: result.text, steps };
}
