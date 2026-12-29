import type { Metadata } from 'next';
import { Reconciliation } from '@/screens/Reconciliation';

export const metadata: Metadata = { title: 'Reconciliation' };
export default function Page() { return <Reconciliation />; }
