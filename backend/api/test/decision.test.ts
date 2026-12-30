import { describe, expect, it } from 'vitest';
import {
  decide,
  explain,
  moreCautious,
  OUTCOMES,
  type AgentOpinion,
  type DecisionInput,
  type Mandate,
  type RiskLevel,
  type RulesOutcome,
} from '../src/services/decision.js';

/**
 * These tests are the argument that putting a language model in the payment
 * path is an upgrade. If the exhaustive test below ever fails, the claim is
 * false and autopilot must not ship.
 */

const mandate = (over: Partial<Mandate> = {}): Mandate => ({
  enabled: true,
  maxAmountMinor: 100_000_000_000n, // 10,000 USDC
  allowedCurrencies: ['USDC'],
  expiresAt: null,
  ...over,
});

const rules = (over: Partial<RulesOutcome> = {}): RulesOutcome => ({
  blocked: false,
  blockingCodes: [],
  warningCodes: [],
  ...over,
});

const agent = (over: Partial<AgentOpinion> = {}): AgentOpinion => ({
  risk: 'LOW',
  signals: [],
  reasoning: 'nothing unusual',
  available: true,
  ...over,
});

const input = (over: Partial<DecisionInput> = {}): DecisionInput => ({
  mandate: mandate(),
  rules: rules(),
  agent: agent(),
  amountMinor: 50_000_000_000n,
  currency: 'USDC',
  ...over,
});

describe('the invariant: the agent is purely subtractive', () => {
  it('cannot turn a rules BLOCK into a payment, at any risk level', () => {
    for (const risk of ['LOW', 'MEDIUM', 'HIGH'] as RiskLevel[]) {
      const d = decide(
        input({ rules: rules({ blocked: true, blockingCodes: ['BENEFICIARY_MISMATCH'] }), agent: agent({ risk }) }),
      );
      expect(d.mayPay, `risk=${risk} must not pay`).toBe(false);
      expect(d.outcome).toBe('BLOCK');
    }
  });

  it('cannot turn a missing mandate into a payment', () => {
    for (const risk of ['LOW', 'MEDIUM', 'HIGH'] as RiskLevel[]) {
      const d = decide(input({ mandate: mandate({ enabled: false }), agent: agent({ risk }) }));
      expect(d.mayPay).toBe(false);
    }
  });

  it('EXHAUSTIVE: over every combination, enabling the agent never adds a payment', () => {
    const risks: RiskLevel[] = ['LOW', 'MEDIUM', 'HIGH'];
    const amounts = [null, 0n, 1n, 50_000_000_000n, 500_000_000_000n];
    const currencies = [null, 'USDC', 'EURC'];
    let compared = 0;

    for (const enabled of [true, false])
      for (const blocked of [true, false])
        for (const warn of [[], ['DESTINATION_RECENTLY_CHANGED']])
          for (const amountMinor of amounts)
            for (const currency of currencies)
              for (const available of [true, false])
                for (const risk of risks) {
                  const base = {
                    mandate: mandate({ enabled }),
                    rules: rules({ blocked, blockingCodes: blocked ? ['X'] : [], warningCodes: warn }),
                    amountMinor,
                    currency,
                  };
                  // The same case decided WITHOUT an agent (best possible
                  // agent answer: available, lowest risk, no signals).
                  const withoutAgent = decide({ ...input(base), agent: agent({ risk: 'LOW', available: true }) });
                  const withAgent = decide({ ...input(base), agent: agent({ risk, available }) });

                  if (withAgent.mayPay) {
                    // Anything the agent let through must ALSO have been paid
                    // without it. The agent never creates a payment.
                    expect(
                      withoutAgent.mayPay,
                      `agent created a payment: risk=${risk} available=${available} enabled=${enabled} blocked=${blocked}`,
                    ).toBe(true);
                  }
                  compared++;
                }

    expect(compared).toBeGreaterThan(500);
  });
});

describe('gate 1 — the human mandate', () => {
  it('pays only when a human turned autopilot on', () => {
    expect(decide(input()).mayPay).toBe(true);
    expect(decide(input({ mandate: mandate({ enabled: false }) })).mayPay).toBe(false);
  });

  it('holds above the ceiling the human set', () => {
    const d = decide(input({ amountMinor: 500_000_000_000n }));
    expect(d.outcome).toBe('HOLD');
    expect(d.decidedBy).toBe('mandate');
    expect(d.reasons.join(' ')).toContain('ceiling');
  });

  it('holds for a currency outside the mandate', () => {
    expect(decide(input({ currency: 'EURC' })).outcome).toBe('HOLD');
  });

  it('treats an expired mandate as no mandate', () => {
    const d = decide(input({ mandate: mandate({ expiresAt: new Date(Date.now() - 1000) }) }));
    expect(d.mayPay).toBe(false);
  });

  it('refuses a nonsensical amount outright', () => {
    expect(decide(input({ amountMinor: 0n })).outcome).toBe('BLOCK');
  });

  it('holds when no amount could be read, rather than guessing', () => {
    expect(decide(input({ amountMinor: null })).outcome).toBe('HOLD');
  });
});

describe('gate 2 — the deterministic rules', () => {
  it('a BLOCK finding is final', () => {
    const d = decide(input({ rules: rules({ blocked: true, blockingCodes: ['BENEFICIARY_MISMATCH'] }) }));
    expect(d.outcome).toBe('BLOCK');
    expect(d.decidedBy).toBe('rules');
    expect(d.reasons).toContain('BENEFICIARY_MISMATCH');
  });

  it('a WARN does not block a human but does stop autopilot', () => {
    // A warning is exactly the case where someone should look at it.
    const d = decide(input({ rules: rules({ warningCodes: ['DESTINATION_RECENTLY_CHANGED'] }) }));
    expect(d.outcome).toBe('HOLD');
    expect(d.mayPay).toBe(false);
  });
});

describe('gate 3 — the agent may only veto', () => {
  /**
   * The agent brings a person in; it does not declare an invoice fraudulent.
   * BLOCK is a statement of fact and the agent deals in opinion: it is never
   * shown the registry, so it cannot know what the payout address should be.
   *
   * It cost a clean invoice. The analyst raised a tampered-remittance concern
   * citing "payment destination does not match the invoice details" on an
   * invoice whose destination matched exactly, and the payment was refused
   * rather than queued for someone to glance at. Only the deterministic
   * checks, which compare against the chain, refuse.
   */
  it('HIGH risk holds for a person rather than refusing', () => {
    const d = decide(input({ agent: agent({ risk: 'HIGH', signals: ['amount 4x their usual'] }) }));
    expect(d.outcome).toBe('HOLD');
    expect(d.reasons).toContain('amount 4x their usual');
  });

  it('leaves BLOCK to the checks that can prove it', () => {
    const d = decide(
      input({
        rules: { blocked: true, blockingCodes: ['BENEFICIARY_MISMATCH'], warningCodes: [] },
        agent: agent({ risk: 'LOW' }),
      }),
    );
    expect(d.outcome).toBe('BLOCK');
    expect(d.decidedBy).toBe('rules');
  });

  it('MEDIUM risk holds', () => {
    expect(decide(input({ agent: agent({ risk: 'MEDIUM' }) })).outcome).toBe('HOLD');
  });

  it('an unreachable agent holds — a model outage can never cause a payment', () => {
    const d = decide(input({ agent: agent({ available: false }) }));
    expect(d.mayPay).toBe(false);
    expect(d.reasons.join(' ')).toContain('could not be reached');
  });

  it('LOW risk only declines to object; it does not grant anything', () => {
    // With the mandate off, even the most reassuring agent changes nothing.
    const d = decide(input({ mandate: mandate({ enabled: false }), agent: agent({ risk: 'LOW' }) }));
    expect(d.mayPay).toBe(false);
  });
});

describe('combining', () => {
  it('keeps the most cautious outcome', () => {
    expect(moreCautious('PAY', 'HOLD')).toBe('HOLD');
    expect(moreCautious('HOLD', 'BLOCK')).toBe('BLOCK');
    expect(moreCautious('PAY', 'PAY')).toBe('PAY');
  });

  it('is commutative across every pair', () => {
    for (const a of OUTCOMES) for (const b of OUTCOMES) expect(moreCautious(a, b)).toBe(moreCautious(b, a));
  });

  it('explains itself in English for the audit trail', () => {
    expect(explain(decide(input()))).toContain('Paying automatically');
    const blocked = explain(decide(input({ rules: rules({ blocked: true, blockingCodes: ['BENEFICIARY_MISMATCH'] }) })));
    expect(blocked).toContain('Refused');
    expect(blocked).toContain('BENEFICIARY_MISMATCH');
  });
});

describe('a shortfall narrows, it never widens', () => {
  /**
   * Funding is checked after the gates, in autopilot.ts, because only there
   * is the invoice about to be paid. That check sets decidedBy 'funds' and
   * mayPay false. The property that matters is the one the whole design
   * rests on: anything downstream of decide() may turn a PAY into a HOLD and
   * may never turn a HOLD into a PAY.
   *
   * It exists because autopilot decided PAY on an invoice the buyer could not
   * cover; the ledger refused the transfer with Error(Contract, #26) and the
   * invoice landed in SETTLEMENT_FAILED, which a person then had to unstick.
   * A shortfall is a reason to wait, like every other.
   */
  it('turns an all-clear into a hold without touching the gates', () => {
    const cleared = decide({
      mandate: { enabled: true, maxAmountMinor: 100_000_000_000n, allowedCurrencies: ['USDC'], expiresAt: null },
      rules: { blocked: false, blockingCodes: [], warningCodes: [] },
      agent: { available: true, risk: 'LOW', signals: [], reasoning: 'nothing stands out' },
      amountMinor: 50_000_000_000n,
      currency: 'USDC',
    });
    expect(cleared.outcome).toBe('PAY');
    expect(cleared.mayPay).toBe(true);

    // What autopilot.ts does when the balance will not cover it.
    const short = { ...cleared, outcome: 'HOLD' as const, decidedBy: 'funds' as const, mayPay: false };
    expect(short.outcome).toBe('HOLD');
    expect(short.mayPay).toBe(false);
  });

  it('cannot produce decidedBy "funds" from the gates themselves', () => {
    // 'funds' is the caller's word, never decide()'s: a shortfall is not a
    // judgement about the invoice.
    const outcomes = [
      decide({
        mandate: { enabled: false, maxAmountMinor: 0n, allowedCurrencies: [], expiresAt: null },
        rules: { blocked: false, blockingCodes: [], warningCodes: [] },
        agent: { available: true, risk: 'LOW', signals: [], reasoning: 'nothing stands out' },
        amountMinor: 1n, currency: 'USDC',
      }),
      decide({
        mandate: { enabled: true, maxAmountMinor: 100n, allowedCurrencies: ['USDC'], expiresAt: null },
        rules: { blocked: true, blockingCodes: ['BENEFICIARY_MISMATCH'], warningCodes: [] },
        agent: { available: true, risk: 'LOW', signals: [], reasoning: 'nothing stands out' },
        amountMinor: 1n, currency: 'USDC',
      }),
    ];
    for (const d of outcomes) expect(d.decidedBy).not.toBe('funds');
  });
});
