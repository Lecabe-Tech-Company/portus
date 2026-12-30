'use client';

import { use } from 'react';
import { ApiScreen } from '@/components/rest-apis/api-screen';

export default function ApiDefinitionPage({ params }: { params: Promise<{ id: string }> }) {
  return <ApiScreen definitionId={use(params).id} />;
}
