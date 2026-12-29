import { T } from '@/lib/theme';
import { figure, story } from './content';
import { DOTTED, PAD } from './styles';

/** Each word is revealed on its own as the paragraph scrolls past. */
const words = (text: string) => text.split(/\s+/).map((w, i) => <span key={i}>{i > 0 && ' '}<span data-w>{w}</span></span>);

export function Story() {
  return (
    <section data-s="story" style={{ background: T.bg, ...PAD, paddingTop: 'clamp(110px,14vw,200px)', paddingBottom: 'clamp(110px,13vw,190px)' }}>
      <div style={{ maxWidth: 1440, margin: '0 auto' }}>
        <p style={{ margin: 0, maxWidth: 1180, fontSize: 'clamp(30px,4.5vw,68px)', fontWeight: 500, letterSpacing: '-.04em', lineHeight: 1.1 }}>
          {words(story.lead)} <span style={{ color: T.redText }}>{words(story.punch)}</span>
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'flex-end', gap: '10px 40px', marginTop: 'clamp(80px,10vw,150px)' }}>
          <div data-rise style={{ ...DOTTED, fontSize: 'clamp(92px,19vw,290px)', lineHeight: 0.8, letterSpacing: '-.06em' }}>{figure.value}</div>
          <p data-rise style={{ margin: 0, flex: '0 1 300px', fontSize: 18, lineHeight: 1.5, color: T.mute }}>
            {figure.text} Source: <a className="ul" href={figure.sourceUrl} style={{ color: T.ink }}>{figure.sourceLabel}</a>.
          </p>
        </div>
      </div>
    </section>
  );
}
