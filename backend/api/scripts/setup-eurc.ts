import {
  Asset, BASE_FEE, Horizon, Keypair, Networks, Operation, TransactionBuilder,
} from '@stellar/stellar-sdk';
import { EXTERNAL } from '@payeeproof/contract-clients';
import '../src/env.js';
import { platformKeypair, buyerKeypair } from '../src/chain.js';

/**
 * Stand up a euro supplier, so an invoice can be paid in the currency the
 * supplier actually asked for.
 *
 * Everything here is one-off setup for the demo, and all of it is ours to do:
 * the platform key is both the issuer of the test assets and the contracts'
 * admin. Nothing in this script touches the USDC path that already works.
 *
 * It is idempotent. Run it twice and the second run finds the trustlines and
 * the pool already there and leaves them alone.
 */

const HORIZON = process.env.STELLAR_HORIZON_URL ?? 'https://horizon-testnet.stellar.org';
const server = new Horizon.Server(HORIZON);

const issuer = platformKeypair();
const USDC = new Asset('USDC', issuer.publicKey());
const EURC = new Asset('EURC', issuer.publicKey());

/**
 * Roughly the real rate, so the demo's figures look like money.
 *
 * A euro is worth MORE than a dollar, so 4,600 EUR costs about 5,000 USD.
 * manageSellOffer takes price as units of the asset being BOUGHT per unit of
 * the asset being SOLD, and selling EURC for USDC means that price is USDC
 * per EURC: 1 / EUR_PER_USD, not EUR_PER_USD. Written the other way round
 * the first run offered euros at a discount to dollars.
 */
const EUR_PER_USD = 0.92;
const USD_PER_EUR = 1 / EUR_PER_USD;

const say = (s: string) => console.log(`\n\x1b[1m▸ ${s}\x1b[0m`);
const did = (s: string) => console.log(`    ${s}`);

async function submit(source: Keypair, build: (b: TransactionBuilder) => TransactionBuilder) {
  const account = await server.loadAccount(source.publicKey());
  const tx = build(
    new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET }),
  ).setTimeout(90).build();
  tx.sign(source);
  return server.submitTransaction(tx);
}

const holds = (account: Horizon.AccountResponse, asset: Asset) =>
  account.balances.some(
    (b) => 'asset_code' in b && b.asset_code === asset.code && b.asset_issuer === asset.issuer,
  );

/** A supplier account we hold the key for, so it can be given a trustline. */
async function euroSupplier(): Promise<Keypair> {
  const existing = process.env.EURO_SUPPLIER_SECRET;
  if (existing) {
    const kp = Keypair.fromSecret(existing);
    did(`using the account already in .env: ${kp.publicKey()}`);
    return kp;
  }
  const kp = Keypair.random();
  did(`created ${kp.publicKey()}`);
  const res = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
  if (!res.ok) throw new Error(`friendbot refused: ${res.status}`);
  did('funded by friendbot');
  console.log(
    `\n\x1b[33m    Add this to .env so the next run reuses it:\x1b[0m\n` +
      `    EURO_SUPPLIER_SECRET=${kp.secret()}\n`,
  );
  return kp;
}

async function trust(kp: Keypair, asset: Asset, limit?: string) {
  const account = await server.loadAccount(kp.publicKey());
  if (holds(account, asset)) {
    did(`${kp.publicKey().slice(0, 8)}… already holds ${asset.code}`);
    return;
  }
  await submit(kp, (b) => b.addOperation(Operation.changeTrust({ asset, limit })));
  did(`${kp.publicKey().slice(0, 8)}… can now hold ${asset.code}`);
}

async function main() {
  say('A supplier that wants euros');
  const supplier = await euroSupplier();

  say('Trustlines');
  await trust(supplier, USDC);
  await trust(supplier, EURC);
  await trust(buyerKeypair(), EURC);

  // The buyer is deliberately NOT given euros. The treasury holds dollars,
  // and buying the euros an invoice is written in, at settlement, in one
  // atomic operation, is the thing being demonstrated. Pre-funding it would
  // mean the conversion never runs and nobody ever sees it.
  say('The buyer holds dollars, not euros');
  did('no EURC issued to the buyer on purpose');

  // A path payment needs a route. We issue both assets, so rather than hope
  // for testnet liquidity we provide it: an offer to swap one for the other
  // at a fixed rate, deep enough that a demo payment never moves the price.
  say('Liquidity, so USDC can become EURC');
  const offers = await server.offers().forAccount(issuer.publicKey()).limit(50).call();
  const already = offers.records.some(
    (o) => (o.selling as { asset_code?: string }).asset_code === 'EURC',
  );
  if (already && !process.env.EURC_REPRICE) {
    did('the issuer is already offering EURC for USDC');
  } else {
    for (const o of offers.records) {
      if ((o.selling as { asset_code?: string }).asset_code !== 'EURC') continue;
      await submit(issuer, (b) =>
        b.addOperation(
          Operation.manageSellOffer({
            selling: EURC, buying: USDC, amount: '0',
            price: { n: 100, d: Math.round(100 * EUR_PER_USD) }, offerId: o.id as string,
          }),
        ),
      );
      did(`withdrew the old offer ${o.id}`);
    }
    await submit(issuer, (b) =>
      b
        .addOperation(Operation.payment({ destination: issuer.publicKey(), asset: USDC, amount: '1' }))
        .addOperation(
          Operation.manageSellOffer({
            selling: EURC,
            buying: USDC,
            amount: '500000',
            // 100/92 = 1.087 USDC per EURC.
            price: { n: 100, d: Math.round(100 * EUR_PER_USD) },
          }),
        ),
    );
    did(`offering 500,000 EURC, priced at ${USD_PER_EUR.toFixed(4)} USDC per EURC`);
  }

  // CCTP mints CIRCLE's USDC, which is a different asset from the test USDC
  // invoices settle in: same code, different issuer, and Stellar treats them
  // as unrelated. Without a market between them, money bridged from Ethereum
  // arrives on Stellar and cannot pay anything. One-for-one, because they are
  // both meant to be a dollar.
  say('A market so bridged dollars can be spent');
  const CIRCLE_USDC = new Asset('USDC', EXTERNAL.circle_usdc_issuer);
  await trust(issuer, CIRCLE_USDC);
  const bridgeOffers = await server.offers().forAccount(issuer.publicKey()).limit(50).call();
  const haveBridge = bridgeOffers.records.some(
    (o) =>
      (o.selling as { asset_code?: string; asset_issuer?: string }).asset_code === 'USDC' &&
      (o.buying as { asset_issuer?: string }).asset_issuer === EXTERNAL.circle_usdc_issuer,
  );
  if (haveBridge) {
    did('already offering test USDC for Circle USDC');
  } else {
    await submit(issuer, (b) =>
      b.addOperation(
        Operation.manageSellOffer({
          selling: USDC, buying: CIRCLE_USDC, amount: '200000', price: '1',
        }),
      ),
    );
    did('offering 200,000 test USDC for Circle USDC, one for one');
  }

  say('Done');
  console.log(`    euro supplier  ${supplier.publicKey()}`);
  console.log(`    EURC issuer    ${issuer.publicKey()}`);
  console.log(`    rate           1 EUR costs ${USD_PER_EUR.toFixed(4)} USD\n`);
}

await main();
