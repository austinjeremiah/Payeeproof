import type { CSSProperties } from 'react';
import { T } from '@/lib/theme';

export const PAD: CSSProperties = { paddingLeft: 'clamp(20px,5vw,80px)', paddingRight: 'clamp(20px,5vw,80px)', boxSizing: 'border-box' };
export const DISPLAY: CSSProperties = { fontWeight: 500, letterSpacing: '-.05em', lineHeight: 0.96, textWrap: 'balance' };
export const DOTTED: CSSProperties = { fontFamily: T.dot, fontWeight: 800 };
