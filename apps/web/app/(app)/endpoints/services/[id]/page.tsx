import { redirect } from 'next/navigation';

/** UX-01: a API agora abre na bancada de endpoints, com a API já selecionada. Links antigos continuam funcionando. */
export default async function ApiServiceRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/endpoints?api=${id === 'unassigned' ? 'none' : encodeURIComponent(id)}`);
}
