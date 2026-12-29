import type { Metadata } from 'next';
import { Approvals } from '@/screens/Approvals';

export const metadata: Metadata = { title: 'Approvals' };
export default function Page() { return <Approvals />; }
