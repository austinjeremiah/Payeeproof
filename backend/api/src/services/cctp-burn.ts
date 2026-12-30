import { EXTERNAL } from '@payeeproof/contract-clients';
import { StrKey } from '@stellar/stellar-sdk';
import { createPublicClient, createWalletClient, http, parseAbi, type Chain, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { baseSepolia, sepolia } from 'viem/chains';
import { buildHookData } from './cctp.js';

/**
 * The outbound leg: burn USDC on an EVM testnet so it is minted on Stellar.
 *
 * The inbound half already existed — fetch Circle's attestation, then call
 * mint_and_forward on the CctpForwarder. This is what starts it, and it is
 * the only part of the round trip that runs on an EVM chain.
 *
 * Only the burn happens here. Circle signs the message a minute or so later
 * and the existing /treasury/cctp routes finish the journey, so this returns
 * the transaction hash that those routes take as their input.
 *
 * The SOURCE chain is a choice — whichever testnet is easiest to fund. The
 * DESTINATION is always Stellar, because arriving on Stellar is the point.
 * fetchAttestation already asks Circle about every source domain, so nothing
 * downstream needs to know which one was used.
 */

/**
 * CCTP V2's TokenMessengerV2 is deployed at the same address on every
 * testnet — a deterministic deploy — so one constant covers them all.
 *
 * Checked on chain, not copied from memory: the first address written here
 * had no code at all, and `depositForBurnWithHook` to an address with no code
 * succeeds as a plain call and burns nothing, so the USDC would have been
 * approved and quietly left behind. This one answers `localMinter()` and
 * `feeRecipient()` on both chains below, the latter being V2-only.
 */
const TOKEN_MESSENGER = '0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA' as const;

/**
 * Where a burn may start. Each USDC address was read on chain and reports
 * symbol "USDC" with 6 decimals; a wrong token address here would approve and
 * burn something that is not money.
 */
const SOURCES = {
  'ethereum-sepolia': {
    chain: sepolia,
    usdc: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
    rpc: 'https://ethereum-sepolia-rpc.publicnode.com',
    faucet: 'https://faucet.circle.com (USDC) · https://sepoliafaucet.com (ETH)',
  },
  'base-sepolia': {
    chain: baseSepolia,
    usdc: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
    rpc: 'https://sepolia.base.org',
    faucet: 'https://faucet.circle.com (USDC) · Base Sepolia faucet (ETH)',
  },
} satisfies Record<string, { chain: Chain; usdc: `0x${string}`; rpc: string; faucet: string }>;

export type SourceChain = keyof typeof SOURCES;
export const SOURCE_CHAINS = Object.keys(SOURCES) as SourceChain[];

/** The same private key is the same address on every EVM chain, so this is the only choice to make. */
function sourceFor(name?: string) {
  const key = (name ?? process.env.CCTP_SOURCE_CHAIN ?? 'ethereum-sepolia') as SourceChain;
  const found = SOURCES[key];
  if (!found) throw new Error(`unknown source chain "${key}" — try ${SOURCE_CHAINS.join(' or ')}`);
  return { name: key, ...found };
}

/** USDC has 6 decimals on EVM and 7 on Stellar; this side is 6. */
const EVM_DECIMALS = 6n;

const ABI = parseAbi([
  'function depositForBurnWithHook(uint256 amount, uint32 destinationDomain, bytes32 mintRecipient, address burnToken, bytes32 destinationCaller, uint256 maxFee, uint32 minFinalityThreshold, bytes hookData) external',
  'function approve(address spender, uint256 amount) external returns (bool)',
  'function allowance(address owner, address spender) external view returns (uint256)',
  'function balanceOf(address owner) external view returns (uint256)',
]);

/**
 * 2000 is CCTP V2's Standard Transfer threshold (1000 is Fast Transfer, which
 * charges for speed). This is a demo of correctness, not of latency, so take
 * the slow path.
 *
 * `maxFee` 0 says we will not pay for speed. It does NOT mean the transfer is
 * free: Circle's `getMinFeeAmount` can require a minimum even on a Standard
 * Transfer, in which case the burn reverts rather than quietly costing more
 * than we agreed to. The simulation below is what turns that into a readable
 * error instead of a failed transaction with the gas already spent.
 */
const MAX_FEE = 0n;
const FINALITY_STANDARD = 2000;

const hex32 = (b: Buffer): Hex => `0x${b.toString('hex')}`;

/**
 * The burn signer. One private key is the same address on every EVM chain, so
 * EVM_PRIVATE_KEY is the honest name; BASE_SEPOLIA_PRIVATE_KEY still works
 * because that is what the key was called when only Base was supported.
 */
export const evmKey = () =>
  process.env.EVM_PRIVATE_KEY || process.env.BASE_SEPOLIA_PRIVATE_KEY || '';

function account() {
  const key = evmKey();
  if (!key) throw new Error('EVM_PRIVATE_KEY is not set');
  return privateKeyToAccount((key.startsWith('0x') ? key : `0x${key}`) as Hex);
}

export interface BurnResult {
  txHash: string;
  /** The amount burned, in Stellar's 7 decimals, so it matches everything else. */
  amountMinor: string;
  recipient: string;
  from: string;
  /** Which testnet it was burned on, so the caller can say where to look. */
  sourceChain: SourceChain;
}

/**
 * Burn `amountMinor` (7 decimals, as everywhere else in this project) on the
 * chosen source testnet, addressed to `recipientStrkey` on Stellar.
 */
export async function burnForStellar(params: {
  amountMinor: bigint;
  recipientStrkey: string;
  /** Defaults to CCTP_SOURCE_CHAIN, then ethereum-sepolia. */
  sourceChain?: string;
}): Promise<BurnResult> {
  const src = sourceFor(params.sourceChain);
  if (params.amountMinor <= 0n) throw new Error('amount must be positive');
  if (!StrKey.isValidEd25519PublicKey(params.recipientStrkey)) {
    throw new Error(`not a Stellar account: ${params.recipientStrkey}`);
  }

  // 7 decimals in, 6 on the wire. Dividing by 10 can only lose a tenth of a
  // microdollar, but refuse rather than silently round someone's money.
  if (params.amountMinor % 10n !== 0n) {
    throw new Error('amount has more precision than USDC carries on an EVM chain (6 decimals)');
  }
  const evmAmount = params.amountMinor / 10n;

  const signer = account();
  const transport = http(process.env.CCTP_SOURCE_CHAIN_RPC || src.rpc);
  const read = createPublicClient({ chain: src.chain, transport });
  const write = createWalletClient({ account: signer, chain: src.chain, transport });

  // Gas is paid in ETH, and an account funded only with USDC cannot send
  // anything at all. Without this the first failure is viem's "gas required
  // exceeds allowance (0)" wrapped around an approve() call, which reads like
  // a contract problem and is not one.
  const gas = await read.getBalance({ address: signer.address });
  if (gas === 0n) {
    throw new Error(
      `${signer.address} holds no ETH on ${src.chain.name}, so it cannot pay gas. ` +
        `Fund it first: ${src.faucet}`,
    );
  }

  const held = await read.readContract({
    address: src.usdc, abi: ABI, functionName: 'balanceOf', args: [signer.address],
  });
  if (held < evmAmount) {
    const say = (v: bigint) => (Number(v) / Number(10n ** EVM_DECIMALS)).toFixed(2);
    throw new Error(
      `${signer.address} holds ${say(held)} USDC on ${src.chain.name}, ` +
        `which will not cover ${say(evmAmount)}`,
    );
  }

  // The messenger moves the USDC, so it needs an allowance first. Only top it
  // up when it is short: an approval is a transaction, and gas here is real.
  const allowed = await read.readContract({
    address: src.usdc, abi: ABI, functionName: 'allowance', args: [signer.address, TOKEN_MESSENGER],
  });
  if (allowed < evmAmount) {
    const approveHash = await write.writeContract({
      address: src.usdc, abi: ABI, functionName: 'approve', args: [TOKEN_MESSENGER, evmAmount],
    });
    await read.waitForTransactionReceipt({ hash: approveHash });
  }

  // mintRecipient AND destinationCaller must both be the forwarder contract.
  // A G… or M… address in either loses the funds permanently, which is why
  // this goes through StrKey.decodeContract rather than any string handling.
  const forwarder = hex32(Buffer.from(StrKey.decodeContract(EXTERNAL.cctp_forwarder)));

  const call = {
    address: TOKEN_MESSENGER,
    abi: ABI,
    functionName: 'depositForBurnWithHook',
    args: [
      evmAmount,
      EXTERNAL.cctp_stellar_domain,
      forwarder,
      src.usdc,
      forwarder,
      MAX_FEE,
      FINALITY_STANDARD,
      hex32(buildHookData(params.recipientStrkey)),
    ],
    account: signer,
  } as const;

  // Ask before paying. A revert found here costs nothing and says why; the
  // same revert found on chain costs gas and says "execution reverted".
  try {
    await read.simulateContract(call);
  } catch (e) {
    throw new Error(`${src.chain.name} would reject this burn: ${(e as Error).message}`);
  }

  const txHash = await write.writeContract(call);
  const receipt = await read.waitForTransactionReceipt({ hash: txHash });
  if (receipt.status !== 'success') {
    throw new Error(`the burn transaction reverted on ${src.chain.name} (${txHash})`);
  }

  return {
    txHash,
    amountMinor: params.amountMinor.toString(),
    recipient: params.recipientStrkey,
    from: signer.address,
    sourceChain: src.name,
  };
}
