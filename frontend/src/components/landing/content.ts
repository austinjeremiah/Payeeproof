/** Everything on the landing page that is data rather than interface copy. */
import demo from '@data/demo.json';
import landing from '@data/landing.json';
import { formatAmount, formatDate } from '@/lib/format';

export const { story, figure, steps, captions, builtOn } = landing;

export const invoice = {
  supplier: demo.supplier.legalName,
  /** The short name used in running text. */
  shortName: demo.supplier.legalName.split(' ')[0],
  number: demo.invoiceNumber,
  due: formatDate(demo.dueDate),
  total: `${formatAmount(demo.amountMinor)} ${demo.currency}`,
};

export const registered = demo.supplier.payoutDestination;
export const onInvoice = demo.attackerDestination;

/** Characters that differ among the first `upTo` of the two addresses. */
export function changedChars(upTo = registered.length) {
  let n = 0;
  for (let i = 0; i < upTo; i++) if (registered[i] !== onInvoice[i]) n++;
  return n;
}
export const counter = (n: number) => String(n).padStart(2, '0');

/** The amount still held, `share` (0..1) of the way through its count-up. */
export const heldAmount = (share: number) => `$${formatAmount((BigInt(demo.amountMinor) * BigInt(Math.round(share * 1e6))) / 1_000_000n)}`;
