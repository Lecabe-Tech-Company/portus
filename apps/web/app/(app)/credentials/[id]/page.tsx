import { ConnectionsScreen } from '@/components/connections/connections-screen';

export default async function ConnectionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ConnectionsScreen key={id} initialId={id} />;
}
