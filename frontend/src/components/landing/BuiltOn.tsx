import { T } from '@/lib/theme';
import { builtOn } from './content';
import { DISPLAY, PAD } from './styles';

export function BuiltOn() {
  return (
    <section data-s="rows" style={{ background: T.ink, color: T.white, ...PAD, paddingTop: 'clamp(80px,9vw,140px)', paddingBottom: 'clamp(90px,9vw,140px)' }}>
      <div style={{ maxWidth: 1440, margin: '0 auto' }}>
        <h2 data-rise style={{ margin: '0 0 clamp(36px,4vw,60px)', fontSize: 'clamp(22px,2vw,30px)', fontWeight: 500, letterSpacing: '-.03em' }}>What it’s built on</h2>
        <dl style={{ margin: 0 }}>
          {builtOn.map((row) => (
            <div key={row.term} data-row style={{ position: 'relative', display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '10px 40px', padding: 'clamp(24px,2.6vw,38px) 0' }}>
              <span data-rule aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 1, background: 'rgba(255,255,255,.28)', transformOrigin: '0 0' }} />
              <dt data-rn style={{ fontSize: 'clamp(36px,5.8vw,88px)', ...DISPLAY, lineHeight: 1 }}>{row.term}</dt>
              <dd style={{ margin: 0, flex: '0 1 380px', fontSize: 17, lineHeight: 1.5, color: '#C9C5C0' }}>{row.text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
