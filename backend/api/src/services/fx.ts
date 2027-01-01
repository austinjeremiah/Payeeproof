import {
  Asset, BASE_FEE, Horizon, Networks, Operation, TransactionBuilder,
} from '@stellar/stellar-sdk';
import { buyerKeypair, platformKeypair } from '../chain.js';
import { env } from '../env.js';
import { formatDisplay } from '../money.js';
import { publish } from '../stream.js';
import { audit } from './audit.js';

/**
 * Getting hold of the currency an invoice is written in.
 *
 * A European supplier bills in euros. The treasury holds dollars. Refusing
 * the invoice for that reason would be absurd, and so would asking a person
 * to go and buy euros first, so the treasury buys them itself, at settlement,
 * in a single operation.
 *
 * That operation is a Stellar path payment, which is atomic: the dollars
 * leave and the euros arrive in the same ledger entry, or neither happens.
 * There is no window in which the money is mid-conversion and no partial
 * state to clean up if the rate moves. A swap built from a sell and a buy
 * would have both.
 *
 * Nothing here decides whether to pay. It runs after the three gates have
 * agreed, and if it fails the payment does not happen.
 */

const HORIZON = () => new Horizon.Server(env.STELLAR_HORIZON_URL);

/** Both demo assets are issued by the platform account. */
const assetFor = (currency: string): Asset =>
  currency.toUpperCase() === 'XLM'
    ? Asset.native()
    : new Asset(currency.toUpperCase(), platformKeypair().publicKey());

/** 7 decimals in, Stellar's classic decimal string out. */
const toDecimal = (minor: bigint) => {
  const neg = minor < 0n;
  const v = neg ? -minor : minor;
  return `${neg ? '-' : ''}${v / 10_000_000n}.${(v % 10_000_000n).toString().padStart(7, '0')}`;
};

const toMinor = (decimal: string) => {
  const [w = '0', f = ''] = decimal.split('.');
  return BigInt(w) * 10_000_000n + BigInt((f + '0000000').slice(0, 7));
};

export interface Holding {
  currency: string;
  amountMinor: bigint;
}

/**
 * Sell everything held of one issuer's asset for the same code from another.
 *
 * Needed because a currency code does not identify an asset on Stellar. What
 * CCTP mints is USDC issued by Circle; what invoices settle in is USDC issued
 * by this project's platform account. Same three letters, unrelated assets,
 * and no amount of asking for "USDC" distinguishes them.
 *
 * Strict-SEND here, unlike everywhere else: the point is to convert a holding
 * whose size we already know, not to arrive at a particular figure. There is
 * nothing to be exact about.
 */
export async function convertHolding(params: {
  code: string;
  fromIssuer: string;
  toIssuer?: string;
  /** Leave unset to convert the whole balance. */
  amountMinor?: bigint;
  invoiceDbId?: string;
}): Promise<ConversionResult> {
  const code = params.code.toUpperCase();
  const from = new Asset(code, params.fromIssuer);
  const to = new Asset(code, params.toIssuer ?? platformKeypair().publicKey());
  if (from.getIssuer() === to.getIssuer()) {
    return { converted: false, reason: 'already the asset we settle in' };
  }

  const server = HORIZON();
  const account = await server.loadAccount(buyerKeypair().publicKey());
  const row = account.balances.find(
    (b) => 'asset_code' in b && b.asset_code === code && b.asset_issuer === from.getIssuer(),
  );
  const held = row ? toMinor(row.balance) : 0n;
  const send = params.amountMinor && params.amountMinor < held ? params.amountMinor : held;
  if (send <= 0n) return { converted: false, reason: `holds no ${code} from that issuer` };

  const quote = await server.strictSendPaths(from, toDecimal(send), [to]).call();
  const best = quote.records[0];
  if (!best) return { converted: false, reason: 'no market between the two issuers' };

  // A floor on what comes back, so a moving book cannot quietly cost 10%.
  const expect = toMinor(best.destination_amount);
  const destMin = expect - expect / 50n;

  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(
      Operation.pathPaymentStrictSend({
        sendAsset: from,
        sendAmount: toDecimal(send),
        destination: buyerKeypair().publicKey(),
        destAsset: to,
        destMin: toDecimal(destMin),
        path: best.path.map((p) =>
          p.asset_type === 'native' ? Asset.native() : new Asset(p.asset_code!, p.asset_issuer!),
        ),
      }),
    )
    .setTimeout(90)
    .build();
  tx.sign(buyerKeypair());
  const res = await server.submitTransaction(tx);

  await audit(params.invoiceDbId ?? null, 'treasury-agent', 'bridged_funds_converted', {
    code,
    fromIssuer: from.getIssuer(),
    sentMinor: send.toString(),
    receivedMinor: expect.toString(),
  }, res.hash);

  return {
    converted: true,
    spentMinor: send.toString(),
    spentCurrency: code,
    receivedMinor: expect.toString(),
    txHash: res.hash,
    reason: `converted ${formatDisplay(send, code)} of bridged ${code} into the asset invoices settle in`,
  };
}

/** What the buyer holds of one currency, right now. */
export async function heldByBuyer(currency: string): Promise<bigint> {
  const asset = assetFor(currency);
  const account = await HORIZON().loadAccount(buyerKeypair().publicKey());
  const row = account.balances.find((b) =>
    asset.isNative()
      ? b.asset_type === 'native'
      : 'asset_code' in b && b.asset_code === asset.getCode() && b.asset_issuer === asset.getIssuer(),
  );
  return row ? toMinor(row.balance) : 0n;
}

export interface ConversionResult {
  converted: boolean;
  /** What it cost, in the currency sold. */
  spentMinor?: string;
  spentCurrency?: string;
  receivedMinor?: string;
  txHash?: string;
  reason: string;
}

/**
 * What it would cost, in `pay`, to end up holding `amountMinor` of `want`.
 *
 * Needed because a shortfall is counted in the currency the invoice is
 * written in, and the money that can be fetched from another chain is
 * dollars. Four euros sixty is not four dollars sixty, and bridging the
 * euro figure leaves the treasury short by the exchange rate: enough to
 * fail, and for the invoice to be held for a person who would have no idea
 * why, since the dollars plainly arrived.
 *
 * Asks the order book rather than any rate we hold, because the order book
 * is what the purchase will actually execute against.
 */
export async function costToBuy(params: {
  want: string;
  amountMinor: bigint;
  /** What would be sold to get it. Defaults to USDC. */
  pay?: string;
}): Promise<bigint | null> {
  const want = params.want.toUpperCase();
  const pay = (params.pay ?? 'USDC').toUpperCase();
  if (want === pay) return params.amountMinor;
  if (params.amountMinor <= 0n) return 0n;

  const quote = await HORIZON()
    .strictReceivePaths([assetFor(pay)], assetFor(want), toDecimal(params.amountMinor))
    .call()
    .catch(() => null);
  const best = quote?.records[0];
  return best ? toMinor(best.source_amount) : null;
}

/**
 * Make sure the buyer holds `amountMinor` of `currency`, buying the shortfall
 * if it does not.
 *
 * Strict-receive rather than strict-send: the invoice says exactly how much
 * the supplier must end up with, so that is the number to fix. What it costs
 * varies with the order book, which is the right way round. Strict-send would
 * fix the spend and let the delivered amount float, and an invoice paid
 * approximately is an invoice paid wrongly.
 */
export async function ensureCurrency(params: {
  currency: string;
  amountMinor: bigint;
  /** Which currency to sell. Defaults to USDC, what the treasury holds. */
  from?: string;
  invoiceDbId?: string;
}): Promise<ConversionResult> {
  const want = params.currency.toUpperCase();
  const sell = (params.from ?? 'USDC').toUpperCase();

  const held = await heldByBuyer(want);
  if (held >= params.amountMinor) {
    return { converted: false, reason: `already holds enough ${want}` };
  }
  if (want === sell) {
    return {
      converted: false,
      reason: `short of ${want} and nothing else to sell for it`,
    };
  }

  // Buy a little more than the shortfall. A payment that lands on the exact
  // figure leaves nothing for the next one and re-converts every time.
  const short = params.amountMinor - held;
  const buy = short + short / 100n;

  const destAsset = assetFor(want);
  const sendAsset = assetFor(sell);
  const server = HORIZON();

  // What it will cost, before agreeing to spend it.
  const quote = await server
    .strictReceivePaths([sendAsset], destAsset, toDecimal(buy))
    .call();
  const best = quote.records[0];
  if (!best) {
    return { converted: false, reason: `no route from ${sell} to ${want}` };
  }

  // A ceiling on the spend, so a moving order book cannot cost more than we
  // agreed. 2% over the quote: enough for ordinary movement between quoting
  // and submitting, not enough to hide a bad price.
  const quoted = toMinor(best.source_amount);
  const sendMax = quoted + quoted / 50n;

  const account = await server.loadAccount(buyerKeypair().publicKey());
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.pathPaymentStrictReceive({
        sendAsset,
        sendMax: toDecimal(sendMax),
        destination: buyerKeypair().publicKey(),
        destAsset,
        destAmount: toDecimal(buy),
        path: best.path.map((p) =>
          p.asset_type === 'native'
            ? Asset.native()
            : new Asset(p.asset_code!, p.asset_issuer!),
        ),
      }),
    )
    .setTimeout(90)
    .build();
  tx.sign(buyerKeypair());

  const res = await server.submitTransaction(tx);

  const result: ConversionResult = {
    converted: true,
    spentMinor: quoted.toString(),
    spentCurrency: sell,
    receivedMinor: buy.toString(),
    txHash: res.hash,
    reason:
      `bought ${formatDisplay(buy, want)} with about ` +
      `${formatDisplay(quoted, sell)}, in one operation`,
  };

  await audit(params.invoiceDbId ?? null, 'treasury-agent', 'currency_converted', {
    boughtMinor: buy.toString(),
    boughtCurrency: want,
    spentMinor: quoted.toString(),
    spentCurrency: sell,
  }, res.hash);
  await publish('treasury.converted', {
    invoiceId: params.invoiceDbId ?? null,
    boughtMinor: buy.toString(),
    boughtCurrency: want,
    spentMinor: quoted.toString(),
    spentCurrency: sell,
    txHash: res.hash,
  });

  return result;
}
