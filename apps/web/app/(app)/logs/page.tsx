import { redirectToMonitoring, type SearchParams } from '@/components/monitoring/legacy-redirect';

export default async function LogsPage({ searchParams }: { searchParams: SearchParams }) {
  await redirectToMonitoring('calls', searchParams);
}
