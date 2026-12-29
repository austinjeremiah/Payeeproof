import { Icon } from '@/components/ui';
import { T } from '@/lib/theme';
import type { AutopilotDecision } from '@/types/api';

/**
 * What autopilot did with this invoice, and why, in its own words.
 *
 * Shown even when it paid — especially then. An autonomous payment a person
 * only discovers from a balance is worse than no autonomy; this is the line
 * that makes it something they can check afterwards.
 */

const TONE = {
  PAY: { bg: T.greenBg, fg: T.greenText, icon: 'bot', lead: 'Autopilot paid this.' },
  HOLD: { bg: T.amberBg, fg: T.amberText, icon: 'finger', lead: 'Autopilot left this for you.' },
  BLOCK: { bg: T.redBg, fg: T.redText, icon: 'ban', lead: 'Autopilot refused this.' },
} as const;

export function AutopilotNote({ decision }: { decision: AutopilotDecision }) {
  const tone = TONE[decision.outcome];
  return (
    <section
      style={{
        display: 'flex', gap: 12, alignItems: 'flex-start', background: tone.bg,
        borderRadius: 20, padding: '14px 18px', position: 'relative', zIndex: 3,
      }}
    >
      <span style={{ color: tone.fg, display: 'flex', marginTop: 1 }}>
        <Icon name={tone.icon} size={18} />
      </span>
      <div style={{ minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 14.5, fontWeight: 600, color: tone.fg }}>{tone.lead}</p>
        {decision.reason && (
          <p style={{ margin: '2px 0 0', fontSize: 13.5, color: T.soft, lineHeight: 1.6 }}>{decision.reason}</p>
        )}
      </div>
    </section>
  );
}
