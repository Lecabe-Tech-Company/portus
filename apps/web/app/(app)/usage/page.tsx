import { redirectToMonitoring, type SearchParams } from '@/components/monitoring/legacy-redirect';

export default async function UsagePage({ searchParams }: { searchParams: SearchParams }) {
  await redirectToMonitoring('usage', searchParams);
}
