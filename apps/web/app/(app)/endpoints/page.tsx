'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { ApiScreen } from '@/components/rest-apis/api-screen';

/** `?api=` abre a API dona daquela instância; `?api=none`, os endpoints sem API. */
function ApisRoute() {
  return <ApiScreen instanceId={useSearchParams().get('api')} />;
}

export default function ApisPage() {
  return <Suspense><ApisRoute /></Suspense>;
}
