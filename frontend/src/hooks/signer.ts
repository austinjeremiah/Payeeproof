'use client';
import type { IconName } from '@/components/ui';
import { env } from '@/lib/env';
import { useConfig } from './queries';

/** Every phrase that says who signs for the buyer. */
const WORDS = {
  passkey: {
    icon: 'finger' as IconName, tag: 'passkey', key: 'your passkey', authorises: 'Your passkey authorises',
    connect: 'Connect with passkey', connectFirst: 'Connect a passkey first', waiting: 'Waiting for your passkey…', approve: 'Approve with passkey',
    line: 'Waiting for your passkey', protection: 'Passkey approval',
    offer: { title: 'Connect a passkey to approve payments', body: 'Your passkey controls a smart account on Stellar. No seed phrase, no browser extension.' },
    account: 'A smart account is a contract on Stellar that holds your approval rights. Its address starts with C, and it is controlled by the passkey on your device, so there is no seed phrase to lose. PAYEEPROOF asks it to approve a payment, and your fingerprint or face is the signature.',
  },
  /** The server holds the buyer's demo key and signs with it, so nothing here may claim a passkey was used. */
  platform: {
    icon: 'key' as IconName, tag: 'buyer’s demo key', key: 'the buyer’s demo key', authorises: 'The buyer’s demo key, held by the server, authorises',
    connect: 'Connect demo wallet', connectFirst: 'Connect the demo wallet first', waiting: 'Using the demo key…', approve: 'Approve with demo key',
    line: 'Waiting for your approval', protection: 'Buyer approval, demo key',
    offer: { title: 'Connect the demo wallet to approve payments', body: 'This demo signs with the buyer’s demo key, which the server holds. It is a testnet account, and no passkey is used.' },
    account: 'A smart account is a contract on Stellar that holds your approval rights and is controlled by a passkey on your device. This demo does not use one. It signs with the buyer’s demo key, an ordinary testnet account whose key the server holds.',
  },
};
export type Signer = ReturnType<typeof useSigner>;

export function useSigner() {
  const config = useConfig().data;
  const mode = config?.mode.signer ?? (env.walletMode === 'demo' && !env.apiMock ? 'platform' : 'passkey');
  const buyer = config?.wallets.buyer;
  return {
    mode, ...WORDS[mode],
    /** How this actor signed, or null when it is a name ("system") or an account the buyer does not hold. */
    tagFor: (actor: string) => (/^[GC][A-Z0-9]{55}$/.test(actor) && (mode === 'passkey' || actor === buyer) ? WORDS[mode].tag : null),
  };
}
