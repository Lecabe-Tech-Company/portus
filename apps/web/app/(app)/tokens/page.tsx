import { redirectToMonitoring, type SearchParams } from '@/components/monitoring/legacy-redirect';

export default async function TokensPage({ searchParams }: { searchParams: SearchParams }) {
  await redirectToMonitoring('usage', searchParams);
}
