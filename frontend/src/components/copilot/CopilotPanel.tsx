'use client';
import { useEffect, useRef, useState } from 'react';
import { useAskCopilot } from '@/hooks/mutations';
import { T } from '@/lib/theme';
import { Icon } from '../ui/Icon';

/**
 * The copilot panel: docked on the right, like an editor's assistant pane.
 *
 * It asks questions of the records and shows which tools answered them. The
 * tool list is not decoration — the copilot can only read, so the useful
 * question about any answer is "where did that come from", and the panel puts
 * that one click away.
 */

interface Turn {
  role: 'user' | 'assistant';
  content: string;
  /** Only on an assistant turn: what it looked at to answer. */
  tools?: string[];
}

/** What each tool actually did, in words a finance person reads. */
const TOOL_SAYS: Record<string, string> = {
  listInvoices: 'read the invoice list',
  getInvoice: 'opened an invoice',
  getSupplier: 'checked the supplier registry',
  getTreasury: 'read the treasury position',
  getAuditTrail: 'read the audit trail',
};

const SUGGESTIONS = [
  'What was refused today, and why?',
  'Why was the last blocked invoice refused? Show both addresses.',
  'What has autopilot paid without me?',
  'Where does the treasury stand?',
];

export function CopilotPanel({ onClose }: { onClose: () => void }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const ask = useAskCopilot();
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [turns, ask.isPending]);

  // Escape closes the panel, as it does every other overlay in the app.
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);

  function send(question: string) {
    const q = question.trim();
    if (!q || ask.isPending) return;
    // The history sent is what came before, not including this question.
    const history = turns.map((t) => ({ role: t.role, content: t.content }));
    setTurns((prev) => [...prev, { role: 'user', content: q }]);
    setDraft('');
    ask.mutate(
      { question: q, history },
      {
        onSuccess: (r) =>
          setTurns((prev) => [
            ...prev,
            { role: 'assistant', content: r.answer, tools: r.steps.map((s) => s.tool) },
          ]),
        onError: (e) =>
          setTurns((prev) => [
            ...prev,
            { role: 'assistant', content: `I could not answer that: ${e.message}` },
          ]),
      },
    );
  }

  return (
    <aside
      aria-label="Copilot"
      style={{
        position: 'fixed', top: 0, right: 0, bottom: 0, width: 'min(420px, 100vw)', zIndex: 20,
        background: T.card, borderLeft: `1px solid ${T.line}`, boxShadow: T.shadowMenu,
        display: 'flex', flexDirection: 'column', fontFamily: T.sans,
      }}
    >
      <header style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '18px 16px 14px 20px', borderBottom: `1px solid ${T.line}` }}>
        <span style={{ width: 30, height: 30, borderRadius: '50%', background: T.ink, color: T.white, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="bot" size={15} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: 14.5, fontWeight: 600 }}>Copilot</p>
          <p style={{ margin: 0, fontSize: 12.5, color: T.mute }}>Reads the records. Cannot pay.</p>
        </div>
        <button type="button" aria-label="Close the copilot" onClick={onClose}
          style={{ background: 'none', border: 0, padding: 6, borderRadius: 999, color: T.mute, cursor: 'pointer' }}>
          <Icon name="x" size={16} />
        </button>
      </header>

      <div style={{ flex: 1, overflowY: 'auto', padding: '16px 16px 8px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {turns.length === 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p style={{ margin: 0, fontSize: 13.5, color: T.soft, lineHeight: 1.55 }}>
              Ask about anything this system did. Every answer comes from the same
              records the pages show, and each one lists what it read.
            </p>
            {SUGGESTIONS.map((s) => (
              <button key={s} type="button" onClick={() => send(s)}
                style={{ textAlign: 'left', background: T.paper, border: `1px solid ${T.line}`, borderRadius: 14, padding: '10px 13px', fontSize: 13.5, color: T.ink, cursor: 'pointer', fontFamily: T.sans }}>
                {s}
              </button>
            ))}
          </div>
        )}

        {turns.map((t, i) => (
          <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: t.role === 'user' ? 'flex-end' : 'stretch' }}>
            <div
              style={{
                maxWidth: t.role === 'user' ? '86%' : '100%',
                background: t.role === 'user' ? T.ink : T.paper,
                color: t.role === 'user' ? T.white : T.body,
                border: t.role === 'user' ? 'none' : `1px solid ${T.line}`,
                borderRadius: 16, padding: '10px 13px', fontSize: 13.5, lineHeight: 1.6,
                whiteSpace: 'pre-wrap', wordBreak: 'break-word',
              }}
            >
              {t.content}
            </div>
            {t.tools && t.tools.length > 0 && (
              <p style={{ margin: '0 2px', fontSize: 12, color: T.mute }}>
                It {[...new Set(t.tools.map((x) => TOOL_SAYS[x] ?? x))].join(', then ')}.
              </p>
            )}
            {t.role === 'assistant' && t.tools && t.tools.length === 0 && (
              <p style={{ margin: '0 2px', fontSize: 12, color: T.mute }}>Answered without reading anything.</p>
            )}
          </div>
        ))}

        {ask.isPending && (
          <p style={{ margin: 0, fontSize: 13, color: T.mute }}>Reading the records…</p>
        )}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); send(draft); }}
        style={{ borderTop: `1px solid ${T.line}`, padding: '12px 16px 16px 20px', display: 'flex', gap: 8, alignItems: 'flex-end' }}
      >
        <textarea
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          // Enter sends; Shift+Enter is a newline, as in every chat input.
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(draft); } }}
          placeholder="Ask about an invoice, a supplier, the treasury…"
          rows={2}
          style={{
            flex: 1, resize: 'none', background: T.paper, border: `1px solid ${T.line}`, borderRadius: 14,
            padding: '9px 12px', fontSize: 13.5, fontFamily: T.sans, color: T.ink, lineHeight: 1.5, outline: 'none',
          }}
        />
        <button
          type="submit"
          aria-label="Send"
          disabled={!draft.trim() || ask.isPending}
          style={{
            width: 38, height: 38, borderRadius: '50%', border: 0, flexShrink: 0,
            background: draft.trim() && !ask.isPending ? T.ink : T.raise,
            color: draft.trim() && !ask.isPending ? T.white : T.mute,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: draft.trim() && !ask.isPending ? 'pointer' : 'default',
          }}
        >
          <Icon name="up" size={16} />
        </button>
      </form>
    </aside>
  );
}
