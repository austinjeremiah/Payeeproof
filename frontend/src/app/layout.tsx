import type { Metadata, Viewport } from 'next';
import { Doto, Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import { ServiceWorkerReset } from '@/components/ServiceWorkerReset';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist' });
const mono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', adjustFontFallback: false });
const doto = Doto({ subsets: ['latin'], weight: ['700', '800'], variable: '--font-doto' });

export const metadata: Metadata = {
  title: { default: 'PAYEEPROOF', template: 'PAYEEPROOF · %s' },
  description: 'PAYEEPROOF stops a payment when an invoice asks for money at an address your supplier never signed for.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#F4F4F3' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${geist.variable} ${mono.variable} ${doto.variable}`}><body><ServiceWorkerReset />{children}</body></html>;
}
