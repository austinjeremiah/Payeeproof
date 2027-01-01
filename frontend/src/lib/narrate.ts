import type { IconName } from '@/components/ui/Icon';
import type { LiveEvent } from '@/hooks/stream';
import { formatAmount, shortAddr, shortTx } from './format';

/**
 * Turn a pipeline event into a sentence a finance person reads.
 *
 * The events are named for the code that raises them — `invoice.screened`,
 * `autopilot.decided` — which is right for a log and useless to a person
 * watching their money move. Everything here is drawn from the event's own
 * payload: the narration says what happened, never what usually happens.
 *
 * An event with nothing worth saying returns null and is dropped, so the
 * story stays a story rather than a feed.
 */

export type Tone = 'working' | 'good' | 'bad' | 'wait';

export interface Beat {
  icon: IconName;
  tone: Tone;
  /** One line, sentence case, no jargon. */
  title: string;
  /** Optional second line with the specifics. */
  detail?: string;
  /** Label/value pairs drawn from the event, shown as a small table. */
  fields?: Array<{ label: string; value: string; tone?: Tone }>;
  /** A settlement or movement hash, if this beat produced one. */
  txHash?: string;
  /** Which invoice this belongs to, so beats can be grouped. */
  invoiceId?: string;
}

const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
const num = (v: unknown) => (typeof v === 'number' ? v : undefined);
const arr = (v: unknown) => (Array.isArray(v) ? v : undefined);

/** "5,000.00 USDC", or undefined when the amount has not been read yet. */
function money(minor: unknown, currency?: unknown): string | undefined {
  const m = str(minor) ?? (typeof minor === 'number' ? String(minor) : undefined);
  if (!m) return undefined;
  return `${formatAmount(m)} ${str(currency) ?? 'USDC'}`;
}

export function narrate(e: LiveEvent): Beat | null {
  const d = e.data;
  const invoiceId = str(d.invoiceId);

  switch (e.event) {
    case 'mail.received': {
      const from = str(d.from);
      const verified = d.senderVerified === true;
      return {
        icon: 'file',
        tone: 'working',
        invoiceId,
        title: from ? `An invoice arrived by email from ${from}.` : 'An invoice arrived by email.',
        detail: str(d.senderNote),
        fields: [
          { label: 'Sender', value: verified ? 'DKIM verified' : 'not verified', tone: verified ? 'good' : 'wait' },
          ...(str(d.subject) ? [{ label: 'Subject', value: str(d.subject)! }] : []),
        ],
      };
    }

    case 'invoice.uploaded':
      // An emailed invoice has already announced itself, with who sent it.
      // Saying "an invoice arrived" again straight after is noise.
      return str(d.source) === 'email'
        ? null
        : { icon: 'file', tone: 'working', title: 'An invoice arrived.', invoiceId };

    case 'invoice.extracting': {
      // Three steps, three different things. Saying the same sentence twice
      // reads as the view stuttering rather than as work being done.
      const SAYS: Record<string, string> = {
        ocr: 'Opening the document and lifting its text.',
        llm: 'Asking the vision model what each value means.',
        normalise: 'Turning what it read into an amount and an address.',
      };
      const title = SAYS[String(d.step)];
      return title ? { icon: 'search', tone: 'working', invoiceId, title } : null;
    }

    case 'invoice.extracted': {
      const x = (d.extraction ?? {}) as Record<string, unknown>;
      const fields: Beat['fields'] = [];
      if (str(x.invoiceNumber)) fields.push({ label: 'Invoice', value: str(x.invoiceNumber)! });
      const amt = money(x.amountMinor, x.currency);
      if (amt) fields.push({ label: 'Amount', value: amt });
      if (str(x.beneficiary)) fields.push({ label: 'Pays to', value: shortAddr(str(x.beneficiary)!) });
      return { icon: 'file', tone: 'good', title: 'Read it.', fields, invoiceId };
    }

    case 'invoice.extraction_failed':
      return {
        icon: 'warn',
        tone: 'bad',
        invoiceId,
        title: 'Could not read the document.',
        detail: str(d.error),
      };

    case 'invoice.screened': {
      const registry = str(d.registrySays);
      const invoice = str(d.invoiceSays);
      const blocked = d.status === 'BLOCKED';
      const live = d.checkedAgainst === 'live-chain';
      const fields: Beat['fields'] = [];
      if (registry) fields.push({ label: 'Registry says', value: shortAddr(registry), tone: 'good' });
      if (invoice) {
        fields.push({
          label: 'Invoice says',
          value: shortAddr(invoice),
          tone: registry && invoice !== registry ? 'bad' : 'good',
        });
      }
      // What this beat says has to come from the comparison it is showing,
      // not from the status. An invoice refused as a duplicate was refused
      // with its payout address correct, and announcing a mismatch above two
      // addresses a viewer can see are identical discredits the one claim
      // this product makes.
      const mismatch = Boolean(registry && invoice && registry !== invoice);
      const codes = (arr(d.findings) ?? []) as Array<{ code?: string; severity?: string }>;
      const otherBlock = codes.find(
        (f) => f?.severity === 'BLOCK' && f.code !== 'BENEFICIARY_MISMATCH',
      )?.code;
      return {
        icon: mismatch ? 'ban' : blocked ? 'warn' : 'shield',
        tone: mismatch ? 'bad' : blocked ? 'wait' : 'good',
        invoiceId,
        title: mismatch
          ? 'The payout address does not match the registry.'
          : blocked
            ? 'The payout address matches, but this invoice cannot be paid.'
            : 'The payout address matches the registry.',
        detail: !mismatch && blocked && otherBlock
          ? `Held on ${otherBlock.toLowerCase().replace(/_/g, ' ')}, not on where the money would go.`
          : live
            ? 'Checked against Stellar, read live for this invoice.'
            : 'Checked against the last known registry state.',
        fields,
      };
    }

    case 'invoice.blocked':
      return {
        icon: 'ban',
        tone: 'bad',
        invoiceId,
        title: 'Refused. Nobody was paid.',
        detail: str(d.code),
      };

    case 'invoice.risk_assessed': {
      const risk = str(d.risk) ?? 'LOW';
      const signals = (arr(d.signals) ?? []) as string[];
      return {
        icon: 'bot',
        tone: risk === 'LOW' ? 'good' : 'bad',
        invoiceId,
        title:
          risk === 'LOW'
            ? 'Nothing about this invoice looks wrong for this supplier.'
            : risk === 'HIGH'
              ? 'This document looks tampered with.'
              : 'Something about this invoice is worth a second look.',
        detail: signals[0] ?? str(d.reasoning),
      };
    }

    case 'autopilot.evaluating':
      return { icon: 'scale', tone: 'working', title: 'Deciding whether to pay it.', invoiceId };

    case 'autopilot.decided': {
      const gates = (arr(d.gates) ?? []) as Array<{ name: string; outcome: string }>;
      const SAYS: Record<string, string> = {
        mandate: 'Your limit',
        rules: 'Policy checks',
        agent: 'Risk review',
      };
      const outcome = str(d.outcome);
      return {
        icon: 'scale',
        tone: outcome === 'PAY' ? 'good' : outcome === 'BLOCK' ? 'bad' : 'wait',
        invoiceId,
        title:
          outcome === 'PAY'
            ? 'All three agreed. Paying without asking.'
            : outcome === 'BLOCK'
              ? 'Refused, and escalated to a person.'
              : 'Held for a person to look at.',
        detail: str(d.summary),
        fields: gates.map((g) => ({
          label: SAYS[g.name] ?? g.name,
          value: g.outcome === 'PAY' ? 'clear' : g.outcome.toLowerCase(),
          tone: g.outcome === 'PAY' ? ('good' as const) : ('bad' as const),
        })),
      };
    }

    case 'invoice.approved':
      return {
        icon: 'scroll',
        tone: 'working',
        invoiceId,
        title: 'Decision recorded on Stellar, where it cannot be edited later.',
        txHash: str(d.txHash),
      };

    // autopilot.paid carries the same payment as invoice.settled and fires
    // just after it. Narrating both says "Paid 5,000.00" twice; the fact that
    // autopilot was the one paying has already been said by autopilot.decided.
    case 'autopilot.paid':
      return null;

    case 'invoice.settled': {
      const amt = money(d.amountMinor, d.currency);
      return {
        icon: 'check',
        tone: 'good',
        invoiceId,
        title: amt ? `Paid ${amt}.` : 'Paid.',
        txHash: str(d.txHash),
      };
    }

    case 'autopilot.held':
      // A refusal has already been narrated by autopilot.decided, with the
      // gate that refused. Only the failures found while trying to settle —
      // a shortfall, a ledger refusal — say something new here.
      return str(d.outcome) === 'BLOCK'
        ? null
        : {
            icon: 'finger',
            tone: 'wait',
            invoiceId,
            title: 'Waiting for a person.',
            detail: str(d.summary),
          };

    case 'autopilot.funding': {
      const owed = money(d.owedMinor, d.currency);
      const held = money(d.heldMinor, d.currency);
      const short = str(d.shortMinor);
      const registered = str(d.registered);
      const currency = str(d.currency) ?? 'USDC';
      const enough = short === '0' || short === null;
      const shortText = short && short !== '0' ? money(short, currency) : undefined;
      return {
        icon: 'scale',
        tone: 'working',
        invoiceId,
        title: enough
          ? `The treasury already holds the ${currency} this invoice is owed in.`
          : `The treasury is short of ${currency}. Going to get it.`,
        detail: registered
          ? `${str(d.supplier) ?? 'This supplier'} is registered to be paid in ${registered}, ` +
            `and this invoice is written in ${currency}. They agree, so it can settle.`
          : undefined,
        fields: [
          ...(owed ? [{ label: 'owed', value: owed }] : []),
          ...(held ? [{ label: 'on hand', value: held }] : []),
          ...(shortText ? [{ label: 'short by', value: shortText, tone: 'wait' as const }] : []),
        ],
      };
    }

    case 'autopilot.bridging': {
      const short = money(d.shortMinor, d.shortCurrency);
      const bridge = money(d.bridgeMinor, 'USDC');
      const cur = str(d.shortCurrency) ?? 'USDC';
      return {
        icon: 'ext',
        tone: 'wait',
        invoiceId,
        title: `Not enough on Stellar. Fetching dollars from ${str(d.source) ?? 'another chain'}.`,
        detail:
          cur === 'USDC'
            ? undefined
            : `The gap is in ${cur}, and what can be fetched is dollars, so this is what ` +
              `those ${cur} cost at the current book rather than the same number again.`,
        fields: [
          ...(short ? [{ label: 'short', value: short, tone: 'wait' as const }] : []),
          ...(bridge ? [{ label: 'bringing', value: bridge }] : []),
        ],
      };
    }

    case 'treasury.converted': {
      const bought = money(d.boughtMinor, d.boughtCurrency);
      const spent = money(d.spentMinor, d.spentCurrency);
      return {
        icon: 'scale',
        tone: 'working',
        invoiceId,
        title: `Bought ${bought ?? 'the currency this invoice is written in'} to pay it.`,
        detail:
          spent && bought
            ? `${spent} became ${bought} in one operation: the dollars leave and the euros ` +
              'arrive together, or neither does.'
            : undefined,
        txHash: str(d.txHash),
      };
    }

    case 'treasury.swept': {
      const amt = money(d.amountMinor, 'XLM');
      return {
        icon: 'bank',
        tone: 'good',
        title: amt ? `Put ${amt} to work earning yield.` : 'Put the surplus to work.',
        txHash: str(d.txHash),
      };
    }

    case 'treasury.recalled': {
      const amt = money(d.amountMinor, 'XLM');
      return {
        icon: 'bank',
        tone: 'working',
        title: amt ? `Pulled ${amt} back from Blend.` : 'Pulled funds back from Blend.',
        txHash: str(d.txHash),
      };
    }

    case 'crosschain.burned': {
      const amt = money(d.amountMinor);
      const where = str(d.sourceChain)?.replace('-', ' ') ?? 'another chain';
      return {
        icon: 'ext',
        tone: 'working',
        invoiceId,
        title: `Stellar is short, so it is fetching dollars from ${where}.`,
        detail: amt ? `${amt} burned there. Circle attests it in about thirty seconds.` : undefined,
        txHash: str(d.txHash),
      };
    }

    case 'crosschain.attested':
      return {
        icon: 'ext',
        tone: 'working',
        invoiceId,
        title: 'Circle signed off on the burn.',
      };

    case 'crosschain.minted': {
      const amt = money(d.amountMinor);
      return {
        icon: 'check',
        tone: 'good',
        invoiceId,
        title: amt ? `${amt} arrived on Stellar.` : 'The dollars arrived on Stellar.',
        txHash: str(d.txHash),
      };
    }

    case 'supplier.change_requested':
      return {
        icon: 'key',
        tone: 'wait',
        title: 'A supplier asked to change where it is paid.',
        detail: 'It must prove it holds the post-quantum key.',
      };

    case 'supplier.change_approved':
      return {
        icon: 'key',
        tone: 'good',
        title: 'Signature verified on-chain. The payout address moved.',
        txHash: str(d.txHash),
      };

    case 'proof.started':
      return { icon: 'scroll', tone: 'working', title: 'Building a zero-knowledge proof.', invoiceId };

    case 'proof.ready':
      return {
        icon: 'scroll',
        tone: 'good',
        invoiceId,
        title: 'Proof verified on-chain without revealing the amount.',
        txHash: str(d.txHash),
      };

    // stream.open and anything unrecognised: nothing worth saying.
    default:
      return null;
  }
}

/** Seconds between two beats, for the "+1.2s" gutter. */
export const secondsBetween = (a: string, b: string) =>
  Math.max(0, (Date.parse(b) - Date.parse(a)) / 1000);

export { shortTx, num };
