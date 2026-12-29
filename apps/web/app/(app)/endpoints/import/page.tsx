'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { ImportFlow } from './import-flow';

function ImportRoute() {
  const params = useSearchParams();
  const preset = params.get('preset');
  const definitionId = params.get('definition');
  return <ImportFlow key={`${preset}|${definitionId}`} preset={preset} definitionId={definitionId} />;
}

export default function ImportApiPage() {
  return <Suspense fallback={<PageHeader title="Importar API" />}><ImportRoute /></Suspense>;
}
