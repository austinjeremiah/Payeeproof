import type { Prisma } from '@prisma/client';
import { buyerKeypair } from '../chain.js';
import { prisma } from '../db.js';
import { formatDisplay } from '../money.js';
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
import { verifyMandate } from './mandate-signing.js';
import { costToBuy, ensureCurrency, heldByBuyer } from './fx.js';
import { topUpFromEvm, topUpSource } from './topup.js';
import { decodeContractError } from '@payeeproof/shared-types';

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

/**
 * Per-supplier mandate, as a human set it and signed it.
 *
 * The signature is checked here, on the way out, rather than once when the
 * mandate was granted. Checking at grant time proves the terms were signed
 * once; checking here proves they are the terms about to be acted on. A
 * mandate whose signature does not cover its current terms is treated as no
 * mandate at all, which means autopilot holds rather than pays.
 */
export async function mandateFor(supplierDbId: string): Promise<Mandate> {
  const row = await prisma.autopilotPolicy.findUnique({ where: { supplierDbId } });
  const off: Mandate = { enabled: false, maxAmountMinor: 0n, allowedCurrencies: [], expiresAt: null };
  if (!row) return off;

  const supplier = await prisma.supplier.findUnique({
    where: { id: supplierDbId },
    select: { supplierId: true },
  });
  if (!supplier?.supplierId) return off;

  const check = verifyMandate(
    {
      supplierId: supplier.supplierId,
      maxAmountMinor: row.maxAmountMinor,
      allowedCurrencies: row.allowedCurrencies,
      expiresAt: row.expiresAt,
    },
    { termsDigest: row.termsDigest, signature: row.signature, signedBy: row.signedBy },
  );
  if (!check.valid) {
    console.warn(`[autopilot] mandate rejected for ${supplier.supplierId}: ${check.reason}`);
    await audit(null, 'autopilot', 'mandate_rejected', {
      supplierId: supplier.supplierId,
      reason: check.reason,
    }).catch(() => {});
    return {
      ...off,
      rejectedReason: `the signed mandate is not being honoured: ${check.reason}`,
    };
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
    // All three, not just the one that objected: the point being made is that
    // three independent checks had to agree, which cannot be shown by naming
    // only the one that did not.
    gates: decision.gates,
  });

  if (!decision.mayPay) {
    await publish('autopilot.held', { invoiceId: inv.id, outcome: decision.outcome, summary });
    return { ran: true, decision };
  }

  // Every gate agreed — but agreeing to pay is not the same as being able to.
  // The chain refuses a transfer it cannot fund, which leaves the invoice in
  // SETTLEMENT_FAILED for a person to unstick. Ask first, and hold instead:
  // a shortfall is a reason to wait, exactly like every other gate's.
  const owed = inv.amountMinor ?? 0n;
  const currency = (inv.currency ?? 'USDC').toUpperCase();

  // What this supplier is registered to be paid in.
  //
  // The settlement contract takes a token address and moves the invoice's own
  // amount of it, so the currency an invoice is written in IS the currency it
  // settles in — there is no third place to express a preference. That makes
  // the registered currency a check rather than an instruction: an invoice
  // denominated in something this supplier never asked for is either a
  // mistake or someone re-denominating a debt, and neither should pay itself.
  const wants = inv.supplier.preferredCurrency?.toUpperCase() ?? null;
  if (wants && wants !== currency) {
    const mismatch =
      `Held for a human: ${inv.supplier.legalName} is registered to be paid in ` +
      `${wants}, and this invoice is written in ${currency}.`;
    await prisma.invoice.update({
      where: { id: inv.id },
      data: { autopilotOutcome: 'HOLD', autopilotReason: mismatch, autopilotDecidedAt: new Date() },
    });
    await audit(inv.id, 'autopilot', 'autopilot_held', {
      reason: 'SETTLEMENT_CURRENCY_MISMATCH',
      registered: wants,
      onInvoice: currency,
    });
    await publish('autopilot.held', { invoiceId: inv.id, outcome: 'HOLD', summary: mismatch });
    return {
      ran: true,
      decision: {
        ...decision,
        outcome: 'HOLD',
        decidedBy: 'funds',
        mayPay: false,
        reasons: [...decision.reasons, `registered to settle in ${wants}, invoiced in ${currency}`],
      },
    };
  }

  // Say what is about to be acquired and why, before acquiring it. A treasury
  // that silently buys a currency is harder to trust than one that says so.
  const onHand = await heldByBuyer(currency).catch(() => null);
  await publish('autopilot.funding', {
    invoiceId: inv.id,
    supplier: inv.supplier.legalName,
    currency,
    registered: wants,
    owedMinor: owed.toString(),
    heldMinor: onHand === null ? null : onHand.toString(),
    shortMinor: onHand === null ? null : (onHand < owed ? (owed - onHand).toString() : '0'),
  });

  // An invoice written in euros is paid in euros. If the treasury is short of
  // them it buys them, in one atomic operation, rather than refusing an
  // invoice for being denominated sensibly. The three gates have already
  // agreed by this point; this only acquires what paying requires.
  const converted = await ensureCurrency({
    currency,
    amountMinor: owed,
    invoiceDbId: inv.id,
  }).catch((e: unknown) => {
    console.error(`[autopilot] could not get ${currency}:`, (e as Error).message);
    return null;
  });
  if (converted?.converted) console.log(`[autopilot] ${converted.reason}`);

  // Still short, which means the dollars to buy it with are not on Stellar
  // either. A treasury holds dollars in more than one place, so before
  // waking anybody, go and get the ones sitting on another chain.
  let afterConversion = await heldByBuyer(currency).catch(() => null);
  if (afterConversion !== null && afterConversion < owed) {
    const short = owed - afterConversion;

    // What is missing is counted in the invoice's currency; what can be
    // fetched from another chain is dollars. For a euro invoice those are
    // different numbers, and bridging the euro one leaves the treasury short
    // by exactly the exchange rate. Ask what the missing euros cost, take off
    // the dollars already here, and bring the difference.
    const needPay = await costToBuy({ want: currency, amountMinor: short }).catch(() => null);
    const havePay = currency === 'USDC' ? (afterConversion ?? 0n) : await heldByBuyer('USDC').catch(() => 0n);
    const bridgeMinor = needPay === null ? short : needPay > havePay ? needPay - havePay : 0n;

    if (bridgeMinor <= 0n) {
      console.log('[autopilot] short of the currency, but the dollars to buy it are already here');
    }
    console.log(
      `[autopilot] short ${formatDisplay(short, currency)}` +
        (currency === 'USDC' ? '' : ` (about ${formatDisplay(bridgeMinor)} to buy)`) +
        `, looking to ${topUpSource()}`,
    );
    await publish('autopilot.bridging', {
      invoiceId: inv.id,
      shortMinor: short.toString(),
      shortCurrency: currency,
      bridgeMinor: bridgeMinor.toString(),
      source: topUpSource(),
    });

    const topped =
      bridgeMinor > 0n
        ? await topUpFromEvm({ shortfallMinor: bridgeMinor, invoiceDbId: inv.id }).catch(
            (e: unknown) => {
              console.error('[autopilot] top-up failed:', (e as Error).message);
              return null;
            },
          )
        : null;
    console.log(`[autopilot] top-up: ${topped?.reason ?? 'not needed'}`);

    if (topped?.topped) {
      // The dollars are here now; buy what the invoice is actually written in.
      await ensureCurrency({ currency, amountMinor: owed, invoiceDbId: inv.id }).catch(() => null);
      afterConversion = await heldByBuyer(currency).catch(() => afterConversion);
    }
  }

  const funds = afterConversion;
  if (funds !== null && funds < owed) {
    const short =
      `Held for a human: the invoice is ${formatDisplay(owed, currency)} and only ` +
      `${formatDisplay(funds, currency)} is available to pay it.`;
    await prisma.invoice.update({
      where: { id: inv.id },
      data: { autopilotOutcome: 'HOLD', autopilotReason: short, autopilotDecidedAt: new Date() },
    });
    await audit(inv.id, 'autopilot', 'autopilot_held', {
      reason: 'INSUFFICIENT_FUNDS',
      currency,
      owedMinor: owed.toString(),
      availableMinor: funds.toString(),
    });
    await publish('autopilot.held', { invoiceId: inv.id, outcome: 'HOLD', summary: short });
    return {
      ran: true,
      decision: {
        ...decision,
        outcome: 'HOLD',
        decidedBy: 'funds',
        mayPay: false,
        reasons: [...decision.reasons, `not enough ${currency} to cover the invoice`],
      },
    };
  }

  // Approve on-chain, then settle.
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
    // "HostError: Error(Contract, #26)" tells a person nothing. Name the
    // refusal the contract actually made.
    const code = decodeContractError(e);
    const said = code ? `the ledger refused it: ${code}` : message;
    await prisma.invoice
      .update({ where: { id: inv.id }, data: { autopilotReason: `Could not settle: ${said}` } })
      .catch(() => {});
    await audit(inv.id, 'autopilot', 'autopilot_failed', { error: message, code });
    await publish('autopilot.held', {
      invoiceId: inv.id,
      outcome: 'HOLD',
      summary: `Could not settle automatically. ${said[0]!.toUpperCase()}${said.slice(1)}.`,
    });
    return { ran: true, decision, error: message };
  }
}
