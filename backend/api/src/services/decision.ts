/**
 * The autopilot decision algebra.
 *
 * Everything autonomous in PAYEEPROOF rests on one invariant, stated here and
 * proved in test/decision.test.ts:
 *
 *     pay  ⟺  mandate_allows  ∧  rules_allow  ∧  agent_does_not_veto
 *
 * Three gates. Each can stop a payment; none can authorise one by itself.
 *
 *   1. MANDATE  — a human turned autopilot on for this supplier, with a
 *                 ceiling and an allowed currency set. Only a person creates
 *                 this, in advance, and it is revocable.
 *   2. RULES    — the deterministic fraud engine and the on-chain verdict.
 *                 Unchanged by anything here.
 *   3. AGENT    — the risk analyst. It may only VETO. It is never consulted
 *                 for permission, and it cannot turn a refusal into a payment.
 *
 * Because the agent is purely subtractive, the set of payments autopilot makes
 * is a SUBSET of what the rules alone would have allowed. That is what makes
 * adding a language model to this path an upgrade rather than a risk: it can
 * only ever withhold money, never release it.
 *
 * If the agent cannot be reached, its verdict is HOLD, not PAY. A model outage
 * must never be able to cause a payment.
 */

/** Ordered by caution. Combining decisions always keeps the most cautious. */
export const OUTCOMES = ['PAY', 'HOLD', 'BLOCK'] as const;
export type Outcome = (typeof OUTCOMES)[number];

const CAUTION: Record<Outcome, number> = { PAY: 0, HOLD: 1, BLOCK: 2 };

/** The more cautious of two outcomes. */
export function moreCautious(a: Outcome, b: Outcome): Outcome {
  return CAUTION[a] >= CAUTION[b] ? a : b;
}

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export interface Mandate {
  /** A human turned this on. Without it nothing is ever paid automatically. */
  enabled: boolean;
  maxAmountMinor: bigint;
  allowedCurrencies: string[];
  /** Optional expiry; an expired mandate authorises nothing. */
  expiresAt?: Date | null;
}

export interface RulesOutcome {
  /** The deterministic engine found a BLOCK-severity finding. */
  blocked: boolean;
  /** Codes of the blocking findings, for the explanation. */
  blockingCodes: string[];
  /** WARN-severity findings. These never block, but they do hold. */
  warningCodes: string[];
}

export interface AgentOpinion {
  risk: RiskLevel;
  signals: string[];
  reasoning: string;
  /** False when the model could not be reached or returned nonsense. */
  available: boolean;
}

export interface DecisionInput {
  mandate: Mandate;
  rules: RulesOutcome;
  agent: AgentOpinion;
  amountMinor: bigint | null;
  currency: string | null;
  now?: Date;
}

export interface Decision {
  outcome: Outcome;
  /** Which gate produced the outcome — the first one that was not PAY. */
  decidedBy: 'mandate' | 'rules' | 'agent' | 'all-clear';
  /** Short reasons, in the order they were found. For the audit row and the UI. */
  reasons: string[];
  /** True only when every gate agreed money may move. */
  mayPay: boolean;
}

/**
 * Gate 1 — the human mandate. Returns PAY only if a person authorised this
 * exact shape of payment in advance.
 */
function mandateGate(input: DecisionInput): { outcome: Outcome; reasons: string[] } {
  const { mandate, amountMinor, currency } = input;
  const now = input.now ?? new Date();
  const reasons: string[] = [];

  if (!mandate.enabled) {
    return { outcome: 'HOLD', reasons: ['autopilot is off for this supplier'] };
  }
  if (mandate.expiresAt && mandate.expiresAt <= now) {
    return { outcome: 'HOLD', reasons: ['the autopilot mandate has expired'] };
  }
  if (amountMinor === null) {
    return { outcome: 'HOLD', reasons: ['no amount could be read from the invoice'] };
  }
  if (amountMinor <= 0n) {
    return { outcome: 'BLOCK', reasons: [`invalid amount ${money(amountMinor)}`] };
  }
  if (amountMinor > mandate.maxAmountMinor) {
    reasons.push(
      `amount ${money(amountMinor)} is above the autopilot ceiling ` +
        `${money(mandate.maxAmountMinor)}`,
    );
    return { outcome: 'HOLD', reasons };
  }
  if (!currency || !mandate.allowedCurrencies.includes(currency)) {
    return {
      outcome: 'HOLD',
      reasons: [`${currency ?? 'unknown currency'} is outside the mandate`],
    };
  }
  return { outcome: 'PAY', reasons: [] };
}

/**
 * Minor units are how money is stored; they are not how a reason should read.
 * These strings are shown to people and fed to the copilot, and a bare
 * 100000000000 invites both to misplace the decimal point — the copilot read
 * one as "$100,000.00" when the ceiling was 10,000.
 */
function money(minor: bigint): string {
  const neg = minor < 0n;
  const abs = neg ? -minor : minor;
  const whole = abs / 10_000_000n;
  const frac = (abs % 10_000_000n) / 100_000n; // two decimal places
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${grouped}.${frac.toString().padStart(2, '0')}`;
}

/** Gate 2 — the deterministic engine. A BLOCK here is final. */
function rulesGate(rules: RulesOutcome): { outcome: Outcome; reasons: string[] } {
  if (rules.blocked) {
    return {
      outcome: 'BLOCK',
      reasons: rules.blockingCodes.length ? rules.blockingCodes : ['blocked by policy'],
    };
  }
  if (rules.warningCodes.length) {
    // A warning never blocks a human, but it always stops an autonomous
    // payment: a warning is precisely the case where someone should look.
    return { outcome: 'HOLD', reasons: rules.warningCodes };
  }
  return { outcome: 'PAY', reasons: [] };
}

/**
 * Gate 3 — the agent. It may only veto.
 *
 * Note what is missing: there is no branch where a LOW risk turns anything
 * into PAY. The agent's best possible answer is "I see no reason to stop",
 * which leaves the other gates' decision untouched.
 */
function agentGate(agent: AgentOpinion): { outcome: Outcome; reasons: string[] } {
  if (!agent.available) {
    return { outcome: 'HOLD', reasons: ['the risk agent could not be reached'] };
  }
  if (agent.risk === 'HIGH') {
    return { outcome: 'BLOCK', reasons: agent.signals.length ? agent.signals : ['high risk'] };
  }
  if (agent.risk === 'MEDIUM') {
    return { outcome: 'HOLD', reasons: agent.signals.length ? agent.signals : ['medium risk'] };
  }
  return { outcome: 'PAY', reasons: [] };
}

/**
 * Combine the three gates. The result is the most cautious of them, and money
 * moves only when all three independently said PAY.
 */
export function decide(input: DecisionInput): Decision {
  const gates = [
    { name: 'mandate' as const, ...mandateGate(input) },
    { name: 'rules' as const, ...rulesGate(input.rules) },
    { name: 'agent' as const, ...agentGate(input.agent) },
  ];

  let outcome: Outcome = 'PAY';
  for (const g of gates) outcome = moreCautious(outcome, g.outcome);

  // Attribute to the first gate that was not PAY, so the UI can say which
  // check stopped it rather than listing everything.
  const decider = gates.find((g) => g.outcome !== 'PAY');
  const reasons = gates.flatMap((g) => g.reasons);

  return {
    outcome,
    decidedBy: decider?.name ?? 'all-clear',
    reasons,
    mayPay: outcome === 'PAY',
  };
}

/** Plain-English summary for the audit trail and the UI. */
export function explain(decision: Decision): string {
  if (decision.mayPay) {
    return 'Mandate, policy checks and risk review all cleared. Paying automatically.';
  }
  const lead =
    decision.outcome === 'BLOCK'
      ? 'Refused and escalated to a human'
      : 'Held for a human to approve';
  const by =
    decision.decidedBy === 'mandate'
      ? 'the autopilot mandate'
      : decision.decidedBy === 'rules'
        ? 'the policy checks'
        : 'the risk review';
  return `${lead} by ${by}: ${decision.reasons.join('; ')}.`;
}
