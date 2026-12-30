import { redirect } from 'next/navigation';

/** O antigo Marketplace virou o catálogo de Conectores; as APIs prontas têm página própria. */
export default async function CatalogPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { tipo } = await searchParams;
  redirect(tipo === 'rest' ? '/catalog/apis' : '/installations?tab=all');
}
