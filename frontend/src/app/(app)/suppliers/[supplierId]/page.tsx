import type { Metadata } from 'next';
import { SupplierDetail } from '@/screens/SupplierDetail';

export const metadata: Metadata = { title: 'Supplier' };
export default async function Page({ params }: { params: Promise<{ supplierId: string }> }) { return <SupplierDetail supplierId={(await params).supplierId} />; }
