'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** O catálogo agora vive unificado dentro de Conectores (/installations). */
export default function CatalogRedirectPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/installations');
  }, [router]);
  return null;
}
