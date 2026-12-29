/**
 * The prototype's scroll engine, unchanged in behaviour. Each scene gets a progress
 * value that eases towards the scroll position, and writes inline styles from it.
 * "Still" mode (very tall window or reduced motion) leaves the page as rendered.
 */
import { T } from '@/lib/theme';
import { changedChars, counter, heldAmount } from './content';

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const seg = (p: number, a: number, b: number) => clamp((p - a) / (b - a));
const inOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const out = (x: number) => 1 - Math.pow(1 - x, 3);

interface Eased { c: number | null }
type Styles = Partial<Record<'transform' | 'opacity' | 'visibility' | 'borderRadius' | 'background' | 'backgroundColor' | 'color' | 'clipPath' | 'zIndex', string | number>>;

export interface ScrollScenes { show(i: number): void; destroy(): void }

export function createScrollScenes(r: HTMLElement): ScrollScenes {
  // The embedded app screens are not part of the page's scenes.
  const all = (q: string) => [...r.querySelectorAll<HTMLElement>(q)].filter((el) => !el.closest('[data-preview]'));
  const one = (q: string) => all(q)[0];

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  /** Original inline styles of everything the engine has touched. */
  const kept = new Map<HTMLElement, string>();
  const captions = all('[data-cap]'), firstOn = captions.map((c) => c.dataset.on ?? '0');
  let mx = 0, my = 0, tx = 0, ty = 0, raf = 0, last = 0, vw = 0, vh = 0;
  let live = false, phone = false, dead = false;
  let E: ReturnType<typeof collect> | null = null;
  let box = { x: 0, y: 0, w: 1, h: 1 };

  const css = (el: HTMLElement | null | undefined, o: Styles) => {
    if (!el) return;
    if (!kept.has(el)) kept.set(el, el.style.cssText);
    Object.assign(el.style, o);
  };
  /** Change text in place so React keeps its own text node. */
  const text = (el: HTMLElement, value: string) => { if (el.firstChild) el.firstChild.nodeValue = value; };

  function collect() {
    return {
      scenes: all('[data-s]').map((el) => ({ el, k: el.dataset.s ?? '', c: null as number | null })),
      rise: all('[data-rise]').map((el) => ({ el, c: null as number | null, off: 0 })),
      rows: all('[data-row]').map((el) => ({ el, a: el.querySelector<HTMLElement>('[data-rule]'), b: el.querySelector<HTMLElement>('[data-rn]'), c: null as number | null })),
      words: all('[data-w]'), l: all('[data-l]'), sub: one('[data-sub]'), pa: one('[data-paper]'), pc: one('[data-pc]'), pay: one('[data-pay]'),
      ck: all('[data-ck]'), say: all('[data-say]'), say5: one('[data-say5]'), g: all('[data-g]'), gg: all('[data-gg]'), n: one('[data-n]'),
      flood: one('[data-flood]'), b: all('[data-b]'), amt: one('[data-amt]'), late: one('[data-late]'), cards: all('[data-c]'),
      fr: one('[data-frame]'), scr: all('[data-scr]'), wm: one('[data-wm]'), wl: all('[data-wl]'),
    };
  }

  const pose = (s: number[]) => all('[data-scr]').forEach((el, i) => {
    const nx = s[i + 1] || 0, y = i ? (1 - s[i]) * 106 : 0;
    css(el, { transform: `translateY(${y - nx * 3}%) scale(${1 - nx * 0.06})`, opacity: 1 - nx * 0.6 });
  });
  const mark = (k: number) => captions.forEach((el, i) => { const v = i === k ? '1' : '0'; if (el.dataset.on !== v) el.dataset.on = v; });

  const scenes: Record<string, (p: number, E: NonNullable<ReturnType<typeof collect>>) => void> = {
    hero(p, E) {
      const a = inOut(seg(p, 0.02, 0.34)), z = seg(p, 0.76, 1), zz = z * z * z, B = box;
      E.l.forEach((el, i) => { const q = seg(p, 0.02 + i * 0.022, 0.24 + i * 0.022); css(el, { transform: `translateX(${-q * q * 75}vw)`, opacity: 1 - q }); });
      const q = seg(p, 0, 0.14);
      css(E.sub, { transform: `translateY(${-q * 60}px)`, opacity: 1 - q, visibility: q === 1 ? 'hidden' : 'visible' });
      const s0 = Math.min(1.12, (vh - (phone ? 330 : 150)) / B.h), cover = Math.max(vw / B.w, vh / B.h) * 1.12, s = 1 + (s0 - 1) * a + (cover - s0) * zz;
      const cy = vh / 2 + (phone ? 28 : 34) * (1 - zz);
      const rx = 14 * (1 - a) - my * 10 * (1 - z), ry = -22 * (1 - a) + mx * 14 * (1 - z);
      css(E.pa, { transform: `translate(${(vw / 2 - B.x) * a}px,${(cy - B.y) * a}px) perspective(1500px) rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${7 * (1 - a)}deg) scale(${s})`, borderRadius: `${10 * (1 - z)}px` });
      css(E.pc, { opacity: 1 - seg(z, 0.25, 0.8) });
      const bad = seg(p, 0.64, 0.69), gone = seg(p, 0.77, 0.87);
      E.ck.forEach((el, i) => css(el, { transform: `scale(${out(seg(p, 0.34 + i * 0.07, 0.39 + i * 0.07))})` }));
      E.say.forEach((el, i) => { const v = out(seg(p, 0.34 + i * 0.07, 0.4 + i * 0.07)); css(el, { opacity: v * (1 - bad * 0.7) * (1 - gone), transform: `translateY(${(1 - v) * 40}px)` }); });
      const w = out(bad);
      css(E.say5, { opacity: w * (1 - gone), transform: `translateY(${(1 - w) * 40}px)` });
      const on = Math.max(1 - seg(p, 0.1, 0.3), bad);
      css(E.pay, { background: `rgba(249,220,225,${on})`, color: on > 0.5 ? '#7E1A30' : T.ink, transform: `scale(${1 + 0.05 * bad})` });
    },
    addr(p, E) {
      const k = seg(p, 0.12, 0.78) * 14;
      text(E.n, counter(changedChars(Math.round(k * 4))));
      const lift = (v: number) => `translateY(${-Math.sin(v * Math.PI) * 14}px)`;
      E.g.forEach((el, i) => {
        const v = seg(k, i, i + 1), bad = el.dataset.bad === '1';
        css(el, { backgroundColor: bad ? `rgba(249,220,225,${v})` : 'transparent', color: v > 0.5 ? (bad ? '#A3223D' : '#8A8784') : T.ink, transform: lift(v) });
      });
      E.gg.forEach((el, i) => css(el, { transform: lift(seg(k, i, i + 1)) }));
    },
    story(p, E) {
      const k = p * (E.words.length + 8);
      E.words.forEach((el, i) => css(el, { opacity: 0.13 + 0.87 * seg(k, i, i + 8) }));
    },
    stop(p, E) {
      const a = seg(p, 0, 0.42), R = Math.hypot(vw, vh) * 0.62;
      css(E.flood, { clipPath: a >= 1 ? 'none' : `circle(${14 + inOut(a) * R}px at 50% 50%)` });
      E.b.forEach((el, i) => css(el, { transform: `translateY(${(1 - out(seg(p, 0.22 + i * 0.035, 0.5 + i * 0.035))) * 60}vh)` }));
      const w = seg(p, 0.6, 0.72);
      css(E.late, { opacity: w, transform: `translateY(${(1 - w) * 30}px)` });
      text(E.amt, heldAmount(out(seg(p, 0.6, 0.95))));
    },
    how(p, E) {
      if (phone) return;
      E.cards.forEach((el, i) => {
        const a = 0.02 + i * 0.165, v = out(seg(p, a, a + 0.19)), hold = Math.sin(seg(p, a + 0.06, a + 0.27) * Math.PI);
        css(el, { transform: `translateY(${(1 - v) * 95 - hold * 3}vh) rotate(${(1 - v) * (i - 2) * 9 + (1 - v) * 10}deg) scale(${1 + hold * 0.05})` });
        css(el.parentElement, { zIndex: hold > 0.02 ? 9 : 1 });
      });
    },
    prod(p, E) {
      const a = out(seg(p, 0, 0.2)), s = [0, inOut(seg(p, 0.32, 0.48)), inOut(seg(p, 0.66, 0.82))];
      css(E.fr, { transform: `perspective(1600px) translateY(${(1 - a) * 16}vh) rotateX(${(1 - a) * 34}deg) scale(${0.82 + 0.18 * a})` });
      pose(s);
      mark(s[2] > 0.5 ? 2 : s[1] > 0.5 ? 1 : 0);
    },
    end(p, E) {
      E.wl.forEach((el, i) => css(el, { transform: `translateY(${(1 - out(seg(p, i * 0.055, 0.5 + i * 0.055))) * 105}%)` }));
    },
  };

  function wake() {
    if (live && !raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
  }

  function tick(now: number) {
    raf = 0;
    if (dead || !live || !E) return;
    const dt = Math.min(50, Math.max(8, now - last));
    last = now;
    const f = 1 - Math.exp(-dt / 95);
    let busy = false;
    /** Ease `o.c` towards `t`; false once it has arrived. */
    const go = (o: Eased, t: number) => {
      if (o.c === null) { o.c = t; return true; }
      const d = t - o.c;
      if (Math.abs(d) < 0.0004) { if (o.c === t) return false; o.c = t; return true; }
      o.c += d * f; busy = true; return true;
    };
    // Read every position first, then write.
    const reads = E.scenes.map((s) => s.el.getBoundingClientRect()), rr = E.rise.map((o) => o.el.getBoundingClientRect().top - o.off),
      rw = E.rows.map((o) => o.el.getBoundingClientRect().top), wt = E.wm.getBoundingClientRect().top;
    const mdx = tx - mx, mdy = ty - my, moving = Math.abs(mdx) + Math.abs(mdy) > 0.002;
    if (moving) { mx += mdx * f * 0.6; my += mdy * f * 0.6; busy = true; }
    for (let i = 0; i < E.scenes.length; i++) {
      const s = E.scenes[i], b = reads[i], k = s.k;
      const t = k === 'story' ? clamp((vh * 0.82 - b.top) / Math.max(1, b.height * 0.62))
        : k === 'end' ? clamp((vh * 1.02 - wt) / (vh * 0.3))
        : clamp(-b.top / Math.max(1, b.height - vh));
      if (go(s, t) || (k === 'hero' && moving && b.bottom > 0)) scenes[k]?.(s.c ?? t, E);
    }
    E.rise.forEach((o, i) => {
      if (!go(o, clamp((vh * 0.98 - rr[i]) / (vh * 0.32)))) return;
      const e = out(o.c ?? 0);
      o.off = (1 - e) * 90;
      css(o.el, { transform: `translateY(${o.off}px)`, opacity: e });
    });
    E.rows.forEach((o, i) => {
      if (!go(o, clamp((vh * 0.98 - rw[i]) / (vh * 0.42)))) return;
      const e = out(o.c ?? 0);
      css(o.a, { transform: `scaleX(${e})` });
      css(o.b, { transform: `translateX(${(1 - e) * 22}vw)`, opacity: 0.12 + 0.88 * e });
    });
    if (busy) raf = requestAnimationFrame(tick);
  }

  /** Put everything back the way React rendered it. */
  function restore() {
    cancelAnimationFrame(raf);
    raf = 0;
    kept.forEach((cssText, el) => { el.style.cssText = cssText; });
    kept.clear();
    const n = one('[data-n]'), amt = one('[data-amt]');
    if (n) text(n, counter(changedChars()));
    if (amt) text(amt, heldAmount(1));
  }

  function setup() {
    restore();
    E = collect();
    phone = innerWidth < 760;
    r.style.setProperty('--k', String(E.fr.offsetWidth / (phone ? 760 : 1440)));
    live = !motion.matches && innerHeight < 1700;
    if (!live) { r.removeAttribute('data-live'); return; }
    r.setAttribute('data-live', '');
    vw = r.clientWidth; vh = innerHeight; last = 0;
    const pa = E.pa;
    css(pa, { transform: 'none' });
    const pin = pa.closest('.pin')!.getBoundingClientRect(), wrap = pa.closest('.hpa')!.getBoundingClientRect();
    box = { x: wrap.left - pin.left + pa.offsetWidth / 2, y: wrap.top - pin.top + pa.offsetHeight / 2, w: pa.offsetWidth, h: pa.offsetHeight };
    wake();
  }

  const onPointer = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    tx = e.clientX / innerWidth - 0.5; ty = e.clientY / innerHeight - 0.5;
    wake();
  };
  addEventListener('scroll', wake, { passive: true, capture: true });
  addEventListener('resize', setup);
  addEventListener('pointermove', onPointer, { passive: true });
  motion.addEventListener('change', setup);
  setup();
  void document.fonts?.ready.then(() => { if (!dead) setup(); });

  return {
    show(k) {
      if (live) { all('[data-stop]')[k]?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
      pose([0, k > 0 ? 1 : 0, k > 1 ? 1 : 0]);
      mark(k);
    },
    destroy() {
      dead = true;
      removeEventListener('scroll', wake, { capture: true });
      removeEventListener('resize', setup);
      removeEventListener('pointermove', onPointer);
      motion.removeEventListener('change', setup);
      restore();
      captions.forEach((el, i) => { el.dataset.on = firstOn[i]; });
      r.removeAttribute('data-live');
      r.style.removeProperty('--k');
    },
  };
}
