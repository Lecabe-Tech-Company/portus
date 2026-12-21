import { Suspense } from 'react';
import { SkeletonRows } from '@/components/ui/skeleton';
import { Marketplace } from './marketplace';

export default function CatalogPage() {
  return <Suspense fallback={<SkeletonRows count={5} rowHeight={70} />}><Marketplace /></Suspense>;
}
