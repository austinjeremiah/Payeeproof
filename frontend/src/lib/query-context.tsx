'use client';
import { createContext, useContext } from 'react';

/**
 * `true` everywhere except inside the landing page's product preview, which renders
 * the real screens from a pre-filled cache and must never call the API or the wallet.
 */
export const LiveContext = createContext(true);
export const useLive = () => useContext(LiveContext);
