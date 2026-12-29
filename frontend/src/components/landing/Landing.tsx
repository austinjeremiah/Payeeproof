'use client';
import { useRef } from 'react';
import { T } from '@/lib/theme';
import { AddressCompare } from './AddressCompare';
import { BuiltOn } from './BuiltOn';
import { Closing } from './Closing';
import { Hero } from './Hero';
import { How } from './How';
import { Nav } from './Nav';
import { Product } from './Product';
import { Stop } from './Stop';
import { Story } from './Story';
import { useScrollScenes } from './useScrollScenes';
import './landing.css';

export function Landing() {
  const root = useRef<HTMLDivElement>(null);
  const show = useScrollScenes(root);
  return (
    <div ref={root} className="L" style={{ position: 'relative', overflowX: 'clip', background: T.bg, color: T.ink, fontFamily: T.sans, fontSize: 16, lineHeight: 1.5, WebkitFontSmoothing: 'antialiased' }}>
      <Nav />
      <main>
        <Hero />
        <AddressCompare />
        <Story />
        <Stop />
        <How />
        <Product onShow={show} />
        <BuiltOn />
        <Closing />
      </main>
    </div>
  );
}
