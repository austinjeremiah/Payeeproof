'use client';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { TxLink } from '@/components/ui';
import { useRefreshAll } from '@/hooks/mutations';
import { post } from '@/lib/api';
import { env } from '@/lib/env';
import { copyFor } from '@/lib/errors';
import { shortAddr } from '@/lib/format';
import { T } from '@/lib/theme';
import type { AgentPurchase } from '@/types/api';

const STEP_MS = 300;
type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : null);

/** "0.01 USDC" from the 402 challenge. */
function priceIn(body: unknown): string | null {
  const price = obj(obj(obj(obj(body).error).details).price), amount = text(price.amount);
  return amount && `${amount} ${text(price.currency) ?? 'USDC'}`;
}

/** Laid out like `{ "a": 1,\n  "b": 2 }`, with long keys and signatures shortened. */
const summarise = (fields: object) =>
  `{ ${Object.entries(fields).map(([k, v]) => `${JSON.stringify(k)}: ${typeof v === 'string' && v.length > 40 ? `"${shortAddr(v)}"` : JSON.stringify(v)}`).join(',\n  ')} }`;

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) { reject(signal.reason); return; }
  const stop = () => { clearTimeout(timer); reject(signal.reason); };
  const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
  signal.addEventListener('abort', stop, { once: true });
});

const Arrow = ({ back }: { back?: boolean }) => <span style={{ color: T.mute }}>{back ? '←' : '→'}</span>;
const reply = (color: string, message: string, extra?: ReactNode) =>
  <><Arrow back /> <span style={{ color }}>{message}</span>{extra && <> &nbsp;{extra}</>}</>;

const Fields = ({ of }: { of: object }) => <span style={{ display: 'block', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{summarise(of)}</span>;

export interface AgentRequest { endpoint: string; supplierId: string }

/** Plays one real paid request into terminal lines. The browser holds no agent wallet, so the server's demo agent pays. */
export function useAgentRun() {
  const [lines, setLines] = useState<ReactNode[]>([]);
  const [running, setRunning] = useState(false);
  const current = useRef<AbortController | null>(null);
  const refresh = useRefreshAll();
  useEffect(() => () => current.current?.abort(), []);

  const run = useCallback(async ({ endpoint, supplierId }: AgentRequest) => {
    current.current?.abort();
    const controller = new AbortController(), { signal } = controller;
    current.current = controller;
    setLines([]); setRunning(true);

    const say = async (line: ReactNode) => { await sleep(STEP_MS, signal); setLines((all) => [...all, line]); };
    const shown = endpoint.replace(/^\/api\/v1/, '').replace(/\/\{supplierId\}/, '');
    const pay = async () => {
      await say(<><Arrow /> the demo agent pays from its own wallet, held by the server…</>);
      let bought: AgentPurchase;
      try { bought = await post<AgentPurchase>('/agent/demo-purchase', { supplierId }); }
      catch (e) { const { title, body } = copyFor(e); await say(reply(T.redText, `${title}. ${body}`)); return; }
      const { agent, amount, currency, txHash, attestation, signature } = bought;
      await say(reply(T.greenText, `paid ${amount} ${currency}`, <>from {shortAddr(agent)} &nbsp;<TxLink hash={txHash} /></>));
      await say(reply(T.greenText, '200 OK', 'signed attestation'));
      await say(<Fields of={attestation} />);
      await say(<><span style={{ color: T.mute }}>signature</span> <Fields of={signature} /></>);
    };
    try {
      await say(<><Arrow /> GET {shown}</>);
      const res = await fetch(`${env.apiUrl}${endpoint.replace('{supplierId}', encodeURIComponent(supplierId))}`, { signal });
      const body = (await res.json().catch(() => null)) as unknown;
      if (res.status !== 402) await say(reply(res.ok ? T.greenText : T.redText, `${res.status} ${res.statusText}`.trim()));
      else {
        await say(reply(T.amberText, '402 Payment Required'));
        const price = priceIn(body);
        await say(<>&nbsp; {price ? `price ${price}` : 'the response states no price'}</>);
        await pay();
      }
    } catch {
      if (signal.aborted) return;
      setLines((all) => [...all, reply(T.redText, 'network error: the API could not be reached')]);
    }
    if (signal.aborted) return;
    setRunning(false);
    void refresh();
  }, [refresh]);

  return { lines, running, run };
}
