import type { Metadata } from 'next';
import { GuideArticle, GuideNotFound } from '@/components/guides/guide-article';
import { findGuide, GUIDES } from '@/lib/guides';

type Params = { params: Promise<{ slug: string }> };

export const generateStaticParams = () => GUIDES.map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const guide = findGuide((await params).slug);
  return { title: guide?.title ?? 'Guia não encontrado', description: guide?.lead };
}

export default async function GuidePage({ params }: Params) {
  const guide = findGuide((await params).slug);
  return guide ? <GuideArticle guide={guide} /> : <GuideNotFound />;
}
