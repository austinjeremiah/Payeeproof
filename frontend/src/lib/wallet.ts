'use client';
import { create } from 'zustand';
import { env } from './env';
import { api, ApiError } from './api';
import type { Config } from '@/types/api';
import demoWallet from '@data/wallet.json';

/**
 * One interface, two wallets. `demo` holds no key: it is a placeholder with the mock API, and
 * the account the server signs with on a live one. `passkey` drives Smart Account Kit. Nothing outside this file knows which one is active.
 */
interface WalletAdapter {
  restore(): Promise<string | null>;
  connect(): Promise<string | null>;
  create(): Promise<string>;
  disconnect(): Promise<void>;
  /** Sign the base64 XDR auth entries returned by a `/prepare` route. */
  sign(entries: string[]): Promise<string[]>;
}

/** New wallets start with one context rule, id 0, which holds the passkey signer. */
const DEFAULT_RULE = 0;
const KEY = 'payeeproof.demo-wallet';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const demoAddress = async () => (env.apiMock ? demoWallet.address : (await api<Config>('/config')).wallets.buyer);
async function connectDemo() {
  if (env.apiMock) await wait(demoWallet.delayMs);
  const address = await demoAddress();
  if (!address) throw new ApiError('SIGNER_NOT_CONFIGURED', 'The server has no buyer key');
  localStorage.setItem(KEY, 'on');
  return address;
}
const demo: WalletAdapter = {
  async restore() {
    const saved = localStorage.getItem(KEY), startsOff = env.apiMock && env.mockScenario === 'empty';
    return saved === 'off' || (startsOff && saved !== 'on') ? null : demoAddress();
  },
  connect: connectDemo,
  create: connectDemo,
  async disconnect() { localStorage.setItem(KEY, 'off'); },
  async sign(entries) { await wait(demoWallet.delayMs); return entries; },
};

/** Loaded on demand: the Stellar SDK is large and list pages do not need it. */
let kitPromise: Promise<import('smart-account-kit').SmartAccountKit> | null = null;
function loadKit() {
  kitPromise ??= import('smart-account-kit').then(({ SmartAccountKit, IndexedDBStorage }) => new SmartAccountKit({
    rpcUrl: env.rpcUrl,
    networkPassphrase: env.networkPassphrase,
    accountWasmHash: env.smartAccountWasmHash,
    webauthnVerifierAddress: env.webauthnVerifier,
    ...(env.relayerUrl ? { relayerUrl: env.relayerUrl } : {}),
    storage: new IndexedDBStorage(),
  }));
  return kitPromise;
}

const passkey: WalletAdapter = {
  async restore() { return (await (await loadKit()).connectWallet())?.contractId ?? null; },
  async connect() { return (await (await loadKit()).connectWallet({ prompt: true }))?.contractId ?? null; },
  async create() {
    // The kit deploys the account through a fee-sponsoring relayer; without one nothing can pay for it.
    if (!env.relayerUrl) throw new ApiError('RELAYER_MISSING', 'NEXT_PUBLIC_RELAYER_URL is not set');
    return (await (await loadKit()).createWallet('PAYEEPROOF', 'PAYEEPROOF approver', { autoSubmit: true })).contractId;
  },
  async disconnect() { await (await loadKit()).disconnect(); },
  async sign(entries) {
    const kit = await loadKit();
    const { xdr, Address } = await import('@stellar/stellar-sdk');
    const signed: string[] = [];
    for (const entry of entries) {
      // Only sign what is addressed to this smart account. Source-account entries
      // are covered by the backend's envelope signature.
      const { credentials } = xdr.SorobanAuthorizationEntry.fromXDR(entry, 'base64');
      const target = 'address' in credentials ? credentials.address : null;
      const mine = target !== null && Address.fromScAddress(target.address).toString() === kit.contractId;
      signed.push(mine ? await kit.signAuthEntry(entry, { contextRuleIds: [DEFAULT_RULE] }) : entry);
    }
    return signed;
  },
};

export const wallet: WalletAdapter = env.walletMode === 'demo' ? demo : passkey;

interface WalletState {
  address: string | null; ready: boolean; busy: boolean;
  restore(): Promise<void>; connect(): Promise<string | null>; create(): Promise<string>; disconnect(): Promise<void>;
}

export const useWalletStore = create<WalletState>((set) => {
  const run = async <A extends string | null>(f: () => Promise<A>) => {
    set({ busy: true });
    try { const address = await f(); if (address) set({ address }); return address; }
    catch (e) { throw e instanceof ApiError ? e : new ApiError('WALLET', String(e)); }
    finally { set({ busy: false }); }
  };
  return {
    address: null, ready: false, busy: false,
    restore: async () => { try { set({ address: await wallet.restore() }); } catch { /* no stored session */ } finally { set({ ready: true }); } },
    connect: () => run(() => wallet.connect()),
    create: () => run(() => wallet.create()),
    disconnect: async () => { try { await wallet.disconnect(); } finally { set({ address: null }); } },
  };
});
