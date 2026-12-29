import type { Metadata } from 'next';
import { Treasury } from '@/screens/Treasury';

export const metadata: Metadata = { title: 'Treasury' };
export default function Page() { return <Treasury />; }
