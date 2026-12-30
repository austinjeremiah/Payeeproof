import { EXTERNAL } from '@payeeproof/contract-clients';
import {
  Asset, BASE_FEE, Horizon, Keypair, Networks, Operation, TransactionBuilder,
} from '@stellar/stellar-sdk';
import '../src/env.js';
import { buyerKeypair, platformKeypair } from '../src/chain.js';

/**
 * Top everything up for a demo, and say plainly what is still missing.
 *
 * `pnpm chain:seed` wants a stellar-cli wallet named payeeproof-admin, which
 * only exists on the machine the contracts were deployed from. The issuer and
 * admin key is in .env on any machine, so this does the same work from there.
 *
 * Testnet assets we issue, we mint. Everything else has to come from a faucet,
 * so this reports those rather than pretending to fix them.
 */

const WANT_USDC = 100_000;
const WANT_XLM = 500;
const WANT_SEPOLIA_USDC = 10;

const server = new Horizon.Server(process.env.STELLAR_HORIZON_URL ?? 'https://horizon-testnet.stellar.org');
const issuer = platformKeypair();
const USDC = new Asset('USDC', issuer.publicKey());

const say = (s: string) => console.log(`\n\x1b[1m▸ ${s}\x1b[0m`);
const ok = (s: string) => console.log(`    \x1b[32m✓\x1b[0m ${s}`);
const did = (s: string) => console.log(`    ${s}`);
const need = (s: string) => console.log(`    \x1b[33m!\x1b[0m ${s}`);

async function balance(who: string, asset: Asset | 'XLM'): Promise<number> {
  const a = await server.loadAccount(who).catch(() => null);
  if (!a) return 0;
  const row = a.balances.find((b) =>
    asset === 'XLM'
      ? b.asset_type === 'native'
      : 'asset_code' in b && b.asset_code === asset.getCode() && b.asset_issuer === asset.getIssuer(),
  );
  return Number(row?.balance ?? 0);
}

async function send(source: Keypair, build: (b: TransactionBuilder) => TransactionBuilder) {
  const account = await server.loadAccount(source.publicKey());
  const tx = build(
    new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET }),
  ).setTimeout(90).build();
  tx.sign(source);
  return server.submitTransaction(tx);
}

/** Ask an EVM chain what an address holds, without pulling in a web3 library. */
async function evm(rpc: string, token: string, who: string) {
  const call = async (body: unknown) =>
    (await (await fetch(rpc, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })).json()) as { result?: string };

  const gas = await call({ jsonrpc: '2.0', id: 1, method: 'eth_getBalance', params: [who, 'latest'] });
  const held = await call({
    jsonrpc: '2.0', id: 2, method: 'eth_call',
    params: [{ to: token, data: `0x70a08231${who.slice(2).toLowerCase().padStart(64, '0')}` }, 'latest'],
  });
  return {
    eth: gas.result ? Number(BigInt(gas.result)) / 1e18 : 0,
    usdc: held.result && held.result !== '0x' ? Number(BigInt(held.result)) / 1e6 : 0,
  };
}

async function main() {
  const buyer = buyerKeypair().publicKey();

  say('XLM, for transaction fees');
  const xlm = await balance(buyer, 'XLM');
  if (xlm >= WANT_XLM) {
    ok(`the buyer holds ${xlm.toFixed(2)} XLM`);
  } else {
    const res = await fetch(`https://friendbot.stellar.org?addr=${buyer}`);
    if (res.ok) ok('topped up from friendbot');
    else need(`only ${xlm.toFixed(2)} XLM. Fund ${buyer} at https://friendbot.stellar.org`);
  }

  say('Test USDC, which we issue');
  const usdc = await balance(buyer, USDC);
  if (usdc >= WANT_USDC / 10) {
    ok(`the buyer holds ${usdc.toLocaleString()} USDC`);
  } else {
    await send(issuer, (b) =>
      b.addOperation(Operation.payment({ destination: buyer, asset: USDC, amount: String(WANT_USDC) })),
    );
    ok(`issued ${WANT_USDC.toLocaleString()} USDC to the buyer`);
  }

  // Deliberately not euros. The treasury holding only dollars is what makes
  // the conversion at settlement happen at all.
  say('Euros: none, on purpose');
  did('the treasury buys them when a euro invoice arrives, which is the point');

  say('Markets');
  const offers = await server.offers().forAccount(issuer.publicKey()).limit(50).call();
  const eur = offers.records.find((o) => (o.selling as { asset_code?: string }).asset_code === 'EURC');
  const bridge = offers.records.find(
    (o) => (o.buying as { asset_issuer?: string }).asset_issuer === EXTERNAL.circle_usdc_issuer,
  );
  eur ? ok(`${Number(eur.amount).toLocaleString()} EURC offered for USDC`)
      : need('no EURC market. Run: pnpm -F @payeeproof/api setup:eurc');
  bridge ? ok(`${Number(bridge.amount).toLocaleString()} USDC offered for bridged USDC`)
         : need('no bridged-dollar market. Run: pnpm -F @payeeproof/api setup:eurc');

  say('The other chain, for the cross-chain demo');
  const key = process.env.EVM_PRIVATE_KEY || process.env.BASE_SEPOLIA_PRIVATE_KEY;
  if (!key) {
    need('EVM_PRIVATE_KEY is not set, so the cross-chain step cannot run');
  } else {
    const { privateKeyToAccount } = await import('viem/accounts');
    const who = privateKeyToAccount((key.startsWith('0x') ? key : `0x${key}`) as `0x${string}`).address;
    const chains = [
      ['ethereum-sepolia', 'https://ethereum-sepolia-rpc.publicnode.com', '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238'],
      ['base-sepolia', 'https://sepolia.base.org', '0x036CbD53842c5426634e7929541eC2318f3dCF7e'],
    ] as const;
    for (const [name, rpc, token] of chains) {
      const b = await evm(rpc, token, who).catch(() => null);
      if (!b) { need(`${name}: could not be reached`); continue; }
      const line = `${name}: ${b.eth.toFixed(4)} ETH, ${b.usdc.toFixed(2)} USDC`;
      if (b.eth > 0 && b.usdc >= WANT_SEPOLIA_USDC) ok(line);
      else {
        need(line);
        if (b.eth === 0) did(`      gas: a ${name} faucet, for ${who}`);
        if (b.usdc < WANT_SEPOLIA_USDC) did(`      USDC: https://faucet.circle.com, pick ${name}`);
      }
    }
  }

  say('Ready');
  console.log(`    buyer    ${buyer}`);
  console.log(`    issuer   ${issuer.publicKey()}\n`);
}

await main();
