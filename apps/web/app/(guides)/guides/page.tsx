import type { Metadata } from 'next';
import { GuideLibrary } from '@/components/guides/guide-library';

export const metadata: Metadata = { title: 'Guias', description: 'Como fazer no Plugway, passo a passo e em português.' };

export default function GuidesPage() {
  return <GuideLibrary />;
}
