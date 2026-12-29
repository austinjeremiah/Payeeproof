import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuditTrail } from '@/screens/AuditTrail';

export const metadata: Metadata = { title: 'Audit trail' };
// The filters live in the URL, and useSearchParams needs a boundary at build time.
export default function Page() { return <Suspense><AuditTrail /></Suspense>; }
