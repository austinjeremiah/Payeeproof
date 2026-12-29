import { Icon } from '@/components/ui';
import { T } from '@/lib/theme';
import { Actions } from './Actions';
import { invoice, onInvoice } from './content';
import { DISPLAY, PAD } from './styles';

const HEADLINE = ['The invoice', 'looks right.', 'The address', 'isn’t.'];
const SAYS = ['Right supplier.', 'Right number.', 'Right date.', 'Right amount.'];
const SAY = { fontSize: 'clamp(26px,3.9vw,60px)', ...DISPLAY } as const;

/** The invoice that swings in, zooms to the middle and gets ticked off line by line. */
function Paper() {
  const rows = [['Supplier', invoice.supplier], ['Number', invoice.number], ['Due', invoice.due], ['Total due', invoice.total]];
  return (
    <div data-paper style={{ width: 'min(440px,80vw)', height: 580, boxSizing: 'border-box', borderRadius: 10, background: T.card, boxShadow: '0 50px 90px -20px rgba(40,34,28,.28),0 12px 30px rgba(40,34,28,.08)', transform: 'perspective(1500px) rotateX(14deg) rotateY(-22deg) rotateZ(7deg)' }}>
      <div data-pc style={{ height: '100%', boxSizing: 'border-box', padding: '34px 32px 30px', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 34 }}>
          <span style={{ fontWeight: 600, fontSize: 16 }}>{invoice.supplier}</span>
          <span style={{ fontSize: 22, fontWeight: 500, letterSpacing: '-.03em' }}>Invoice</span>
        </div>
        {rows.map(([label, value]) => (
          <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 46, borderBottom: `1px solid ${T.line}` }}>
            <span style={{ flex: '0 0 74px', color: T.mute, fontSize: 13 }}>{label}</span>
            <span style={{ flex: 1, minWidth: 0, fontWeight: 500, fontSize: 15 }}>{value}</span>
            <span data-ck aria-hidden="true" className="ck" style={{ display: 'grid', placeItems: 'center', width: 22, height: 22, borderRadius: '50%', background: T.ink, color: T.white }}><Icon name="check" size={13} /></span>
          </div>
        ))}
        <div style={{ flex: 1 }} />
        <div data-pay style={{ padding: '14px 16px', borderRadius: 10, background: T.redBg, color: '#7E1A30' }}>
          <div style={{ fontSize: 13, marginBottom: 6 }}>Pay to (Stellar)</div>
          <div style={{ fontFamily: T.mono, fontSize: 14, lineHeight: 1.5, wordBreak: 'break-all', fontWeight: 500 }}>{onInvoice}</div>
        </div>
      </div>
    </div>
  );
}

export function Hero() {
  return (
    <section id="top" data-s="hero" className="trk" style={{ '--len': 420 }}>
      <div className="pin" style={{ background: T.bg, ...PAD, display: 'flex', alignItems: 'center' }}>
        <div style={{ width: '100%', maxWidth: 1440, margin: '0 auto', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 40, paddingTop: 70, boxSizing: 'border-box' }}>
          <div className="htx" style={{ flex: '1 1 540px', minWidth: 0, position: 'relative', zIndex: 2 }}>
            <h1 style={{ margin: 0, fontSize: 'clamp(50px,8.3vw,132px)', ...DISPLAY }}>
              {HEADLINE.map((text, i) => (
                <span key={text} data-l style={{ display: 'block' }}>
                  <span style={{ display: 'block', overflow: 'hidden', padding: '.04em .06em .14em 0', marginBottom: '-.18em' }}>
                    <span className="up" style={{ display: 'block', color: i === HEADLINE.length - 1 ? T.redText : T.ink, animationDelay: `${120 + i * 90}ms` }}>{text}</span>
                  </span>
                </span>
              ))}
            </h1>
            <div data-sub>
              <div className="up2" style={{ display: 'flex', flexDirection: 'column', gap: 26, marginTop: 34 }}>
                <p style={{ margin: 0, maxWidth: 500, fontSize: 19, lineHeight: 1.5, color: T.mute }}>PAYEEPROOF stops a payment when an invoice asks for money at an address your supplier never signed for.</p>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 26px' }}><Actions /></div>
              </div>
            </div>
          </div>
          <div className="hpa" style={{ flex: '0 1 auto', marginRight: 'clamp(0px,3vw,50px)' }}>
            <div className="swing"><Paper /></div>
          </div>
        </div>
        <div className="says" aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', ...PAD }}>
          <div className="sl" style={{ ...SAY, lineHeight: 1.16 }}>{SAYS.map((s) => <div key={s} data-say>{s}</div>)}</div>
          <div className="sr" style={{ ...SAY, color: T.redText }}><div data-say5>Wrong<br className="nb" />{' address.'}</div></div>
        </div>
      </div>
    </section>
  );
}
