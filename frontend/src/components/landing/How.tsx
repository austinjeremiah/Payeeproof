import { T } from '@/lib/theme';
import { steps } from './content';
import { DotPicture } from './DotPicture';
import { DISPLAY, PAD } from './styles';

const TINTS = [
  '118deg,#DCE6EA 0%,#F7FAFB 42%,#E6EEF1 64%,#D5E1E6 100%',
  '118deg,#F6E7D6 0%,#FEFAF5 42%,#F8ECDD 64%,#F2DFC8 100%',
  '118deg,#F3C9D1 0%,#FBE9EC 34%,#F6D5DB 58%,#EFBDC7 100%',
  '118deg,#E0DDF0 0%,#FAF9FD 42%,#E9E6F5 64%,#D8D4EC 100%',
  '118deg,#D8EBE1 0%,#F6FBF8 42%,#E2F1E9 64%,#CFE6DA 100%',
];
/** Resting height of each card: a shallow arc. */
const ARC = [56, 26, 0, 26, 56];

export function How() {
  return (
    <section id="how" data-s="how" className="trk trkd" style={{ '--len': 420 }}>
      <div className="pin pind" style={{ background: T.bg, ...PAD, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        <div style={{ width: '100%', maxWidth: 1440, margin: '0 auto', paddingTop: 80, boxSizing: 'border-box' }}>
          <h2 data-h style={{ margin: '0 0 clamp(26px,5vh,56px)', fontSize: 'clamp(38px,5.6vw,86px)', ...DISPLAY }}>Five steps before<br />{' money moves.'}</h2>
          <ol className="stl" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', gap: 10, alignItems: 'stretch' }}>
            {steps.map((s, i) => (
              <li key={s.title} className="stc" style={{ '--y': `${ARC[i]}px`, flex: '1 1 0', minWidth: 0 }}>
                <div data-c style={{ boxSizing: 'border-box', height: '100%', minHeight: 460, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 30, padding: 26, borderRadius: 28, background: `linear-gradient(${TINTS[i]})`, boxShadow: '0 0 0 1.5px #FFFFFF,0 24px 50px -18px rgba(40,34,28,.22)' }}>
                  <DotPicture name={s.picture} />
                  <div>
                    <h3 style={{ margin: '0 0 10px', fontSize: 36, fontWeight: 500, letterSpacing: '-.04em', lineHeight: 1 }}>{s.title}</h3>
                    <p style={{ margin: 0, fontSize: 16, lineHeight: 1.45, color: '#3B3734' }}>{s.text}</p>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
