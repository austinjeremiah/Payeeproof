import { T } from '@/lib/theme';
import { Actions } from './Actions';
import { DISPLAY, DOTTED, PAD } from './styles';

/** The last call to action, the giant wordmark and the footer. */
export function Closing() {
  return (
    <section data-s="end" style={{ background: T.bg, ...PAD, paddingTop: 'clamp(110px,12vw,180px)', paddingBottom: 28, overflow: 'hidden' }}>
      <div style={{ maxWidth: 1560, margin: '0 auto' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 36 }}>
          <h2 data-rise style={{ margin: 0, fontSize: 'clamp(46px,8.3vw,132px)', ...DISPLAY }}>Pay who you<br />meant to pay.</h2>
          <div data-rise style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '8px 26px' }}><Actions /></div>
        </div>
        <div data-wm aria-hidden="true" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 'clamp(80px,9vw,140px)', ...DOTTED, fontSize: '15.6vw', lineHeight: 0.8, letterSpacing: '-.05em' }}>
          {[...'PAYEEPROOF'].map((c, i) => <span key={i} data-wl style={{ display: 'block' }}>{c}</span>)}
        </div>
        <footer style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '8px 30px', marginTop: 34, fontSize: 15, color: T.mute }}>
          <span>PAYEEPROOF, supplier payment security on Stellar</span>
          <span>Runs on testnet and hasn’t been audited. Don’t use it with real money yet.</span>
        </footer>
      </div>
    </section>
  );
}
