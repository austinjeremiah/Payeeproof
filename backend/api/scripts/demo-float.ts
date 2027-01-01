/**
 * Set the buyer's Stellar operating float.
 *
 * A treasury does not keep everything in one place. The dollars that pay this
 * week's invoices sit on the chain that settles them; the rest sits wherever
 * it earns or wherever it arrived. That is the ordinary state of affairs, and
 * it is also the only honest way to show the cross-chain leg: the agent goes
 * to Ethereum for the difference because the difference genuinely is not on
 * Stellar, not because a button said to.
 *
 *   pnpm -F @payeeproof/api demo:float              # 12.00 USDC, 0 EURC
 *   TARGET=5000 pnpm -F @payeeproof/api demo:float  # put it back
 *
 * The platform account issues both assets, so this is a mint or a burn
 * depending on which way the balance has to move, and nothing is lost either
 * way: sending an issued asset back to its issuer retires it, and the issuer
 * can always issue more.
 */
import {
  Asset, BASE_FEE, Horizon, Networks, Operation, TransactionBuilder,
} from '@stellar/stellar-sdk';
import { buyerKeypair, platformKeypair } from '../src/chain.js';
import { env } from '../src/env.js';

const TARGET = process.env.TARGET ?? '12';
const EURC_TARGET = process.env.EURC_TARGET ?? '0';

const server = () => new Horizon.Server(env.STELLAR_HORIZON_URL);

const dec = (n: number) => n.toFixed(7);

async function balanceOf(code: string): Promise<number | null> {
  const acct = await server().loadAccount(buyerKeypair().publicKey());
  const row = acct.balances.find(
    (b) => 'asset_code' in b && b.asset_code === code
      && b.asset_issuer === platformKeypair().publicKey(),
  );
  return row ? Number(row.balance) : null;
}

/** Move `code` until the buyer holds exactly `want`. */
async function setTo(code: string, want: number) {
  const have = await balanceOf(code);
  if (have === null) {
    console.log(`  ${code}: the buyer has no trustline, nothing to set`);
    return;
  }
  const delta = Number((want - have).toFixed(7));
  if (Math.abs(delta) < 0.0000001) {
    console.log(`  ${code}: already ${have.toFixed(2)}`);
    return;
  }

  const asset = new Asset(code, platformKeypair().publicKey());
  // Issuing: the platform pays the buyer. Retiring: the buyer pays the issuer.
  const payer = delta > 0 ? platformKeypair() : buyerKeypair();
  const to = delta > 0 ? buyerKeypair().publicKey() : platformKeypair().publicKey();

  const s = server();
  const account = await s.loadAccount(payer.publicKey());
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination: to, asset, amount: dec(Math.abs(delta)) }))
    .setTimeout(60)
    .build();
  tx.sign(payer);
  const res = await s.submitTransaction(tx);

  console.log(
    `  ${code}: ${have.toFixed(2)} -> ${want.toFixed(2)} ` +
      `(${delta > 0 ? 'issued' : 'retired'} ${Math.abs(delta).toFixed(2)})  ${res.hash.slice(0, 12)}`,
  );
}

async function main() {
  console.log(`\n  buyer ${buyerKeypair().publicKey()}\n`);
  await setTo('USDC', Number(TARGET));
  await setTo('EURC', Number(EURC_TARGET));
  console.log(
    `\n  The float is now ${Number(TARGET).toFixed(2)} USDC. An invoice larger than what\n` +
      `  is left after the others have paid will send the agent to Ethereum.\n`,
  );
}

main().catch((e: unknown) => {
  console.error((e as Error).message);
  process.exit(1);
});
