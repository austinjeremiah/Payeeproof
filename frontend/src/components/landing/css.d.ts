import 'react';

/** The scroll layout is driven by two CSS variables set inline. */
declare module 'react' {
  interface CSSProperties { '--len'?: number; '--y'?: string }
}
