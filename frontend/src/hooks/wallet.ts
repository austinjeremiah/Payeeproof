'use client';
import { useCallback } from 'react';
import { useLive } from '@/lib/query-context';
import { useWalletStore } from '@/lib/wallet';
import { toast, toastError } from '@/components/ui/Toast';
import { shortWallet } from '@/lib/format';
import previewWallet from '@data/wallet.json';
import { errorCode } from '@/lib/errors';
import { useSigner } from './signer';

/** The connected account plus connect/create with the right messages. Use this, not the store. */
export function useWallet() {
  const live = useLive();
  const s = useWalletStore();
  const signer = useSigner();
  const create = useCallback(async () => {
    try { const a = await s.create(); toast('Smart account created', { body: shortWallet(a) }); } catch (e) { toastError(e); }
  }, [s]);
  const connect = useCallback(async () => {
    const offer = () => toast('No wallet found on this device', { body: 'Create one to approve payments.', action: { label: 'Create wallet', onClick: () => void create() } });
    try { if (!(await s.connect())) offer(); } catch (e) { if (errorCode(e) === 'WALLET') offer(); else toastError(e); }
  }, [s, create]);
  return {
    address: live ? s.address : previewWallet.address, ready: live ? s.ready : true, busy: s.busy, connect, create, disconnect: s.disconnect,
    /** Pass to `disabledReason` on any button that needs a signature. */
    reason: live && !s.address ? signer.connectFirst : null,
  };
}
