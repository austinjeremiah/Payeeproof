'use client';
import { useEffect } from 'react';

/**
 * A button that turns busy or is swapped out drops focus to <body>, outside the dialog's
 * Escape and Tab handling. Pull focus back into the dialog whenever `state` changes.
 */
export function useKeepFocus(state: unknown) {
  useEffect(() => {
    const at = document.activeElement;
    if (at && at !== document.body && !at.matches(':disabled')) return;
    [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1)?.focus({ preventScroll: true });
  }, [state]);
}
