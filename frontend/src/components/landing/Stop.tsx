import { T } from '@/lib/theme';
import { heldAmount, invoice } from './content';
import { DISPLAY, DOTTED, PAD } from './styles';

export function Stop() {
  return (
    <section data-s="stop" className="trk" style={{ '--len': 260 }}>
      <div className="pin" style={{ background: T.bg }}>
        <div data-flood style={{ position: 'absolute', inset: 0, background: T.rose, color: '#3A0A14', ...PAD, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', paddingTop: 120, paddingBottom: 'clamp(36px,6vh,64px)' }}>
          <h2 style={{ margin: 0, fontSize: 'clamp(38px,6vw,92px)', ...DISPLAY }}>No match.<br />No payment.</h2>
          <div aria-hidden="true" style={{ display: 'flex', justifyContent: 'space-between', ...DOTTED, fontSize: '23.5vw', lineHeight: 0.72, letterSpacing: '-.05em', color: T.redText }}>
            {[...'blocked'].map((c, i) => <span key={i} data-b style={{ display: 'block' }}>{c}</span>)}
          </div>
          <div data-late style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-end', gap: '18px 40px' }}>
            <div>
              <div style={{ fontSize: 16, marginBottom: 4 }}>Still in your account</div>
              <div data-amt style={{ ...DOTTED, fontSize: 'clamp(44px,5.4vw,80px)', lineHeight: 1, letterSpacing: '-.04em' }}>{heldAmount(1)}</div>
            </div>
            <p style={{ margin: 0, maxWidth: 470, fontSize: 19, lineHeight: 1.5 }}>The address on the invoice isn’t the one {invoice.shortName} signed for, so the payment stops. The contract holding the money refuses it as well, even if someone skips our website.</p>
          </div>
        </div>
      </div>
    </section>
  );
}
