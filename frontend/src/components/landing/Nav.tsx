import Link from 'next/link';
import { Icon } from '@/components/ui';
import { T } from '@/lib/theme';

const SECTIONS = [['#problem', 'Problem'], ['#how', 'How it works'], ['#product', 'Product']] as const;
const ROW = { display: 'flex', alignItems: 'center', minHeight: 44 } as const;

// In-page anchors still go through the router: a history entry it did not write breaks "Back" from the app.
export function Nav() {
  return (
    <div style={{ position: 'sticky', top: 0, zIndex: 50, height: 0 }}>
      <nav aria-label="Main" className="navin" style={{ position: 'relative', top: 16, width: 'max-content', maxWidth: 'calc(100% - 24px)', margin: '0 auto', boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: 'clamp(12px,2.4vw,34px)', padding: 6, borderRadius: 999, background: 'rgba(255,255,255,.9)', backdropFilter: 'blur(14px)', boxShadow: '0 6px 30px rgba(20,17,15,.10)' }}>
        <Link href="#top" style={{ ...ROW, gap: 10, color: T.ink, fontSize: 15 }}>
          <span style={{ display: 'flex' }}>
            <span aria-hidden="true" style={{ display: 'grid', placeItems: 'center', width: 36, height: 36, borderRadius: '50%', background: T.ink, color: T.white }}><Icon name="shield" size={17} /></span>
          </span>
          <span><b style={{ fontWeight: 700 }}>PAYEE</b>PROOF</span>
        </Link>
        <div className="navl" style={{ display: 'flex', gap: 26, fontSize: 15 }}>
          {SECTIONS.map(([href, label]) => <Link key={href} href={href} style={ROW}>{label}</Link>)}
        </div>
        <Link className="b" href="/overview" style={{ ...ROW, padding: '0 20px', borderRadius: 999, background: T.ink, color: T.white, fontSize: 15, fontWeight: 500, whiteSpace: 'nowrap' }}>Open the app</Link>
      </nav>
    </div>
  );
}
