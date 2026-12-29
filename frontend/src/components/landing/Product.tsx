'use client';
import dynamic from 'next/dynamic';
import { T } from '@/lib/theme';
import { captions } from './content';
import { DISPLAY, PAD } from './styles';

/** Real app screens, loaded after the page. Each sits in a fixed-size frame, so nothing moves when they arrive. */
const ProductPreview = dynamic(() => import('./ProductPreview').then((m) => m.ProductPreview), { ssr: false });
const SCREENS = [
  { name: 'overview', transform: 'translateY(-3%) scale(.94)' },
  { name: 'invoice', transform: 'none' },
  { name: 'supplier', transform: 'translateY(106%)' },
] as const;
/** Scroll positions (share of the track) that each caption jumps to. */
const STOPS = [0.25, 0.56, 0.95];

export function Product({ onShow }: { onShow: (i: number) => void }) {
  return (
    <section id="product" data-s="prod" className="trk" style={{ '--len': 420, background: T.ink, color: T.white }}>
      {STOPS.map((p) => <span key={p} data-stop aria-hidden="true" style={{ position: 'absolute', left: 0, width: 1, height: 1, top: `calc(${p}*(100% - 100vh))` }} />)}
      <div className="pin" style={{ ...PAD, display: 'flex', alignItems: 'center' }}>
        <div style={{ width: '100%', maxWidth: 1560, margin: '0 auto', paddingTop: 76, boxSizing: 'border-box', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'clamp(18px,4vw,64px)' }}>
          <div className="pl" style={{ flex: '1 1 300px', minWidth: 0 }}>
            <h2 style={{ margin: '0 0 clamp(18px,4.5vh,44px)', fontSize: 'clamp(34px,3.9vw,62px)', ...DISPLAY, lineHeight: 1 }}>For the person who presses pay.</h2>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {captions.map((c, i) => (
                <li key={c.title}>
                  <button type="button" className="cap" data-cap data-on={i === 1 ? '1' : '0'} onClick={() => onShow(i)} style={{ display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 0, borderTop: '1px solid rgba(255,255,255,.2)', padding: '20px 0', color: T.white, boxShadow: 'none' }}>
                    <span style={{ display: 'block', fontSize: 'clamp(20px,1.9vw,27px)', fontWeight: 500, letterSpacing: '-.03em', lineHeight: 1.15 }}>{c.title}</span>
                    <span className="capd" style={{ display: 'block', marginTop: 8, fontSize: 16, lineHeight: 1.45 }}>{c.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div className="pr" style={{ flex: '999 1 620px', minWidth: 0 }}>
            <div data-frame inert aria-hidden="true" style={{ position: 'relative', height: 640, borderRadius: 20, overflow: 'hidden', boxShadow: '0 0 0 8px #2A2623,0 60px 120px rgba(0,0,0,.5)', pointerEvents: 'none' }}>
              {SCREENS.map((s) => (
                <div key={s.name} data-scr style={{ position: 'absolute', inset: 0, overflow: 'hidden', borderRadius: 20, background: T.bg, transform: s.transform }}>
                  <div className="scin" data-preview style={{ width: 1440, transformOrigin: '0 0', transform: 'scale(var(--k,.66))' }}>
                    <ProductPreview screen={s.name} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
