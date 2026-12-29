'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { createScrollScenes, type ScrollScenes } from './scrollScenes';

let firstVisit = true;

/** Runs the scroll engine over `root` while mounted. Returns "show product screen i" for the captions. */
export function useScrollScenes(root: RefObject<HTMLElement | null>) {
  const engine = useRef<ScrollScenes | null>(null);
  // Layout effect: the live layout must be in place before the browser restores a scroll position.
  useLayoutEffect(() => {
    if (!root.current) return;
    const e = createScrollScenes(root.current);
    engine.current = e;
    return () => { e.destroy(); engine.current = null; };
  }, [root]);
  // On a direct load of /#section the browser jumps before the live layout exists, so jump again.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const loaded = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      if (firstVisit && loaded?.type === 'navigate' && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' });
      firstVisit = false;
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return useCallback((i: number) => engine.current?.show(i), []);
}
