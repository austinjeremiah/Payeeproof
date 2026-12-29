import type { Metadata } from 'next';
import { Invoices } from '@/screens/Invoices';

export const metadata: Metadata = { title: 'Invoices' };
export default function Page() { return <Invoices />; }
