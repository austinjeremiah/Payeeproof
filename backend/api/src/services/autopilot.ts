import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { publish } from '../stream.js';
import { audit } from './audit.js';
import {
  decide,
  explain,
  type AgentOpinion,
  type Decision,
  type Mandate,
  type RulesOutcome,
} from './decision.js';
import { approveInvoice, payInvoice } from './settlement.js';
import { sweepSurplus } from './treasury-agent.js';

/**
 * Autopilot: the autonomous settlement loop.
 *
 * It runs after screening. It never decides anything itself — decision.ts
 * combines the human's mandate, the deterministic rules and the risk agent,
 * and autopilot only carries out the result.
 *
 * The invariant it relies on: money moves only when all three gates
 * independently said PAY. See decision.ts.
 */

/** Per-supplier mandate, as a human set it. */
export async function mandateFor(supplierDbId: string): Promise<Mandate> {
  const row = await prisma.autopilotPolicy.findUnique({ where: { supplierDbId } });
  if (!row) {
    return { enabled: false, maxAmountMinor: 0n, allowedCurrencies: [], expiresAt: null };
  }
  return {
    enabled: row.enabled,
    maxAmountMinor: row.maxAmountMinor,
    allowedCurrencies: row.allowedCurrencies,
    expiresAt: row.expiresAt,
  };
}

export interface AutopilotResult {
  ran: boolean;
  decision?: Decision;
  approveTx?: string;
  payTx?: string;
  sweptTx?: string;
  error?: string;
}

/**
 * Decide and, if every gate agreed, pay — then put the surplus to work.
 *
 * Called by the screening worker once an invoice has been screened. Returns
 * `ran: false` when there is nothing to do, so the caller stays simple.
 */
export async function runAutopilot(invoiceDbId: string): Promise<AutopilotResult> {
  const inv = await prisma.invoice.findUnique({
    where: { id: invoiceDbId },
    include: { supplier: true, findings: true, extraction: true },
  });
  if (!inv?.supplier) return { ran: false };

  // Already handled, or not in a state autopilot acts on.
  if (inv.status !== 'VERIFIED' && inv.status !== 'BLOCKED') return { ran: false };

  const mandate = await mandateFor(inv.supplier.id);

  // With no mandate there is nothing autonomous to do. Say so quietly rather
  // than filling the audit trail with non-events.
  if (!mandate.enabled && inv.status === 'BLOCKED') return { ran: false };

  const rules: RulesOutcome = {
    blocked: inv.findings.some((f) => f.severity === 'BLOCK'),
    blockingCodes: inv.findings.filter((f) => f.severity === 'BLOCK').map((f) => f.code),
    warningCodes: inv.findings.filter((f) => f.severity === 'WARN').map((f) => f.code),
  };

  // The risk agent's opinion was stored by the worker during screening.
  const stored = (inv.extraction?.llmResponse ?? null) as { risk?: AgentOpinion } | null;
  const agentOpinion: AgentOpinion = stored?.risk ?? {
    risk: 'LOW',
    signals: [],
    reasoning: 'no assessment recorded',
    available: false, // absent assessment must HOLD, never pay
  };

  await publish('autopilot.evaluating', { invoiceId: inv.id, supplier: inv.supplier.legalName });

  const decision = decide({
    mandate,
    rules,
    agent: agentOpinion,
    amountMinor: inv.amountMinor,
    currency: inv.currency,
  });

  const summary = explain(decision);
  await prisma.invoice.update({
    where: { id: inv.id },
    data: {
      autopilotOutcome: decision.outcome,
      autopilotReason: summary,
      autopilotDecidedAt: new Date(),
    },
  });
  await audit(inv.id, 'autopilot', `autopilot_${decision.outcome.toLowerCase()}`, {
    decidedBy: decision.decidedBy,
    reasons: decision.reasons,
    risk: agentOpinion.risk,
    riskReasoning: agentOpinion.reasoning,
  } as Prisma.InputJsonValue);
  await publish('autopilot.decided', {
    invoiceId: inv.id,
    outcome: decision.outcome,
    decidedBy: decision.decidedBy,
    summary,
    signals: agentOpinion.signals,
  });

  if (!decision.mayPay) {
    await publish('autopilot.held', { invoiceId: inv.id, outcome: decision.outcome, summary });
    return { ran: true, decision };
  }

  // Every gate agreed. Approve on-chain, then settle.
  try {
    const approval = await approveInvoice(inv.id);
    if (!approval.allowed) {
      // The chain disagreed with our local view: trust the chain.
      await publish('autopilot.held', {
        invoiceId: inv.id,
        outcome: 'BLOCK',
        summary: `The on-chain policy refused this invoice (${approval.reason}).`,
      });
      return { ran: true, decision, approveTx: approval.txHash };
    }

    const payment = await payInvoice(inv.id);
    await publish('autopilot.paid', {
      invoiceId: inv.id,
      txHash: payment.txHash,
      amountMinor: payment.amountMinor,
    });

    // Money that is not needed now should be earning. A sweep that fails must
    // never undo a payment that succeeded, so it is caught — but it is logged,
    // because a treasury agent that silently does nothing is worse than none.
    const swept = await sweepSurplus().catch((e: unknown) => {
      console.error('[autopilot] sweep failed:', (e as Error).message);
      return null;
    });
    console.log(
      '[autopilot] sweep:',
      swept ? (swept.moved ? `moved ${swept.amountMinor}` : swept.reason) : 'unavailable',
    );
    return {
      ran: true,
      decision,
      approveTx: approval.txHash,
      payTx: payment.txHash,
      sweptTx: swept?.txHash,
    };
  } catch (e) {
    const message = (e as Error).message;
    await prisma.invoice
      .update({ where: { id: inv.id }, data: { autopilotReason: `settlement failed: ${message}` } })
      .catch(() => {});
    await audit(inv.id, 'autopilot', 'autopilot_failed', { error: message });
    await publish('autopilot.held', {
      invoiceId: inv.id,
      outcome: 'HOLD',
      summary: `Could not settle automatically: ${message}`,
    });
    return { ran: true, decision, error: message };
  }
}
