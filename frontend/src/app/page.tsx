import type { Metadata } from 'next';
import { Landing } from '@/components/landing/Landing';

export const metadata: Metadata = { title: { absolute: 'PAYEEPROOF · The invoice looks right. The address isn’t.' } };
export default function Page() { return <Landing />; }
