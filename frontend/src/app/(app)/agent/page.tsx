import type { Metadata } from 'next';
import { AgentPayments } from '@/screens/AgentPayments';

export const metadata: Metadata = { title: 'Agent payments' };
export default function Page() { return <AgentPayments />; }
