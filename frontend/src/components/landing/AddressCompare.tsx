import { T } from '@/lib/theme';
import { changedChars, counter, invoice, onInvoice, registered } from './content';
import { DISPLAY, DOTTED, PAD } from './styles';

const chunk = (a: string) => a.match(/.{1,4}/g) ?? [];

/** An address in groups of four. With `against`, differing groups are marked. */
function Groups({ address, against }: { address: string; against?: string }) {
  const ref = against ? chunk(against) : null;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,minmax(0,1fr))', gap: '.14em .16em', fontFamily: T.mono, fontWeight: 500, fontSize: 'clamp(16px,4.35vw,66px)', lineHeight: 1.16, letterSpacing: '-.02em' }}>
      {chunk(address).map((g, i) => {
        const bad = ref !== null && g !== ref[i];
        return (
          <span key={i} {...(ref ? { 'data-g': true } : { 'data-gg': true })} data-bad={bad ? '1' : '0'}
            style={{ display: 'block', textAlign: 'center', padding: '.06em 0', borderRadius: '.22em', ...(bad ? { background: T.redBg, color: '#A3223D' } : null) }}>
            {g}
          </span>
        );
      })}
    </div>
  );
}

const BLOCK = { display: 'flex', flexDirection: 'column', gap: 12 } as const;
const LABEL = { margin: 0, fontSize: 16, color: T.mute } as const;

export function AddressCompare() {
  return (
    <section id="problem" data-s="addr" className="trk" style={{ '--len': 300 }}>
      <div className="pin" style={{ background: T.card, ...PAD, display: 'flex', alignItems: 'center' }}>
        <div style={{ width: '100%', maxWidth: 1440, margin: '0 auto', paddingTop: 70, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 'clamp(26px,4.6vh,48px)' }}>
          <h2 style={{ margin: 0, fontSize: 'clamp(34px,5vw,76px)', ...DISPLAY, lineHeight: 1.02 }}>
            <span data-n style={{ ...DOTTED, color: T.redText, letterSpacing: '-.04em' }}>{counter(changedChars())}</span>{` of ${registered.length} characters changed.`}<br />
            <span style={{ color: T.mute }}>Would you have noticed?</span>
          </h2>
          <div style={BLOCK}><p style={LABEL}>The address {invoice.shortName} registered</p><Groups address={registered} /></div>
          <div style={BLOCK}><p style={LABEL}>The address on this invoice</p><Groups address={onInvoice} against={registered} /></div>
        </div>
      </div>
    </section>
  );
}
