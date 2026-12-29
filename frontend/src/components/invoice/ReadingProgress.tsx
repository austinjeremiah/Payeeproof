import { T } from '@/lib/theme';

export function ReadingProgress({ label, found, fraction }: { label: string; found: number; fraction: number }) {
  return (
    <section aria-live="polite" className="rise" style={{ borderRadius: 24, background: T.card, padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
        <strong style={{ fontWeight: 600, fontSize: 17 }}>{label}</strong>
        <span style={{ color: T.mute, fontVariantNumeric: 'tabular-nums' }}>{found} of 5 fields</span>
      </div>
      <div role="progressbar" aria-label="Screening progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)}
        style={{ height: 6, borderRadius: 3, background: T.raise, overflow: 'hidden' }}>
        <div style={{ height: 6, borderRadius: 3, background: T.ink, width: `${fraction * 100}%`, transition: 'width .9s cubic-bezier(.3,.8,.3,1)' }} />
      </div>
    </section>
  );
}
