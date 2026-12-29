/** The 19 × 19 dot-matrix pictures on the step cards. */
import { T } from '@/lib/theme';

type DotStyle = readonly [r: number, fill: string];
const S: DotStyle = [1.1, 'rgba(20,17,15,.28)'], B: DotStyle = [3.9, T.ink], R: DotStyle = [3.9, '#C43D57'], M: DotStyle = [2.2, 'rgba(20,17,15,.5)'];
const between = (v: number, a: number, b: number) => v >= a && v <= b;
const TICK = new Set(['5,9', '6,10', '7,11', '8,12', '9,11', '10,10', '11,9', '12,8', '13,7', '6,9', '7,10', '8,11', '9,10', '10,9', '11,8', '12,7']);

const PICTURES: Record<string, { label: string; dot: (x: number, y: number) => DotStyle }> = {
  lattice: {
    label: 'A lattice of points, the maths behind the supplier key',
    dot: (x, y) => ((x + 2 * y) % 5 === 0 ? B : (x + 2 * y) % 5 === 2 ? M : S),
  },
  document: {
    label: 'A document with one line highlighted',
    dot: (x, y) => {
      if (((x === 3 || x === 15) && between(y, 1, 17)) || ((y === 1 || y === 17) && between(x, 3, 15))) return B;
      if ((y === 4 || y === 6) && between(x, 5, y === 4 ? 9 : 12)) return B;
      if (y === 9 && between(x, 5, 11)) return B;
      return (y === 13 || y === 14) && between(x, 5, 13) ? R : S;
    },
  },
  compare: {
    label: 'Two rows of blocks, the second mostly different',
    dot: (x, y) => {
      const u = x - 2;
      if (between(u, 0, 14) && u % 4 !== 3) {
        if (between(y, 4, 6)) return B;
        if (between(y, 12, 14)) return u < 3 ? B : R;
      }
      return S;
    },
  },
  fingerprint: {
    label: 'A fingerprint',
    dot: (x, y) => {
      const dx = x - 9, dy = (y - 9.5) * 0.82, r = Math.hypot(dx, dy), k = Math.round(r), a = (Math.atan2(dy, dx) * 180) / Math.PI;
      const gap = (k === 4 && a > 60 && a < 120) || (k === 6 && a > 20 && a < 48) || (k === 8 && a > 100 && a < 128);
      return k <= 8 && k % 2 === 0 && Math.abs(r - k) < 0.5 && !gap ? B : S;
    },
  },
  paid: {
    label: 'A tick inside a ring',
    dot: (x, y) => {
      const r = Math.hypot(x - 9, y - 9);
      return (r >= 7.5 && r < 8.6) || TICK.has(`${x},${y}`) ? B : S;
    },
  },
};

export function DotPicture({ name }: { name: string }) {
  const p = PICTURES[name];
  if (!p) return null;
  return (
    <svg role="img" aria-label={p.label} viewBox="0 0 190 190" style={{ display: 'block', width: '100%', maxWidth: 190, height: 'auto' }}>
      {Array.from({ length: 361 }, (_, i) => {
        const x = i % 19, y = Math.floor(i / 19), [r, fill] = p.dot(x, y);
        return <circle key={i} cx={x * 10 + 5} cy={y * 10 + 5} r={r} fill={fill} />;
      })}
    </svg>
  );
}
