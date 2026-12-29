'use client';

import { ConnectScreen } from '@/components/connect/connect-screen';
import type { ConnectTarget } from '@/components/connect/connect-model';

// Fora do componente para manter a mesma referência entre renderizações.
const BY_URL: ConnectTarget = { kind: 'url' };

export default function ConnectByUrlPage() {
  return <ConnectScreen target={BY_URL} />;
}
