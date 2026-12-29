'use client';
import { useLayoutEffect, useState, useSyncExternalStore } from 'react';

const subscribe = () => () => {};
const greetingNow = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning,' : h < 18 ? 'Good afternoon,' : 'Good evening,'; };
/** The static landing preview cannot know the visitor's clock, so the server says "Welcome,". */
export const useGreeting = () => useSyncExternalStore(subscribe, greetingNow, () => 'Welcome,');

const MS = 1300, ONE = 1_000_000;
/** Counts up to a money amount once, staying in BigInt so the digits never pass through a float. */
export function useCountUp(target: bigint | null, enabled: boolean): bigint | null {
  const [eased, setEased] = useState(1);
  const ready = target !== null;
  useLayoutEffect(() => {
    if (!ready || !enabled || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    const t0 = performance.now();
    const frame = (t: number) => {
      const k = Math.min(Math.max((t - t0) / MS, 0), 1);
      setEased(1 - (1 - k) ** 4);
      if (k < 1) raf = requestAnimationFrame(frame);
    };
    setEased(0);
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); setEased(1); };
  }, [ready, enabled]);
  return target === null || eased >= 1 ? target : (target * BigInt(Math.round(eased * ONE))) / BigInt(ONE);
}
