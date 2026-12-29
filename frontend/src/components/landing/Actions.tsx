import Link from 'next/link';
import { T } from '@/lib/theme';

/** The two calls to action, used in the hero and again at the end. */
export function Actions() {
  return (
    <>
      <Link className="b" href="/overview" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: 52, padding: '0 26px', borderRadius: 999, fontSize: 16, fontWeight: 500, whiteSpace: 'nowrap', boxSizing: 'border-box', background: T.ink, color: T.white }}>
        Open the app
      </Link>
      <Link className="ul" href="/overview?demo=1" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 52, fontSize: 16, fontWeight: 500, color: T.ink, whiteSpace: 'nowrap' }}>
        Watch it stop a fraud
      </Link>
    </>
  );
}
