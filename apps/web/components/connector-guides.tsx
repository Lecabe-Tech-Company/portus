'use client';

import { BookOpen, PlayCircle, Wrench } from 'lucide-react';
import { Markdown } from '@/components/markdown';

/** Mesma lista do servidor (normalizeVideoUrl / CSP frame-src). Revalida antes de montar o iframe. */
const VIDEO_ORIGINS = new Set(['https://www.youtube-nocookie.com', 'https://player.vimeo.com', 'https://www.loom.com']);

export function embedAllowed(src: string | null | undefined): src is string {
  if (!src) return false;
  try {
    const url = new URL(src);
    return VIDEO_ORIGINS.has(url.origin) && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** Vídeo de apresentação (RN-OC-011): só embed de domínios permitidos, em iframe isolado. */
export function ConnectorVideo({ src, title }: { src: string | null | undefined; title: string }) {
  if (!embedAllowed(src)) return null;
  return (
    <div className="relative w-full overflow-hidden rounded-[var(--radius-control)] border border-[var(--border)] bg-black pt-[56.25%]">
      <iframe
        src={src}
        title={title}
        className="absolute inset-0 h-full w-full"
        sandbox="allow-scripts allow-same-origin allow-presentation"
        referrerPolicy="no-referrer"
        allow="fullscreen; picture-in-picture"
        loading="lazy"
      />
    </div>
  );
}

type GuideVars = { callbackUrl?: string | null; clientMetadataUrl?: string | null };

/** Guia de configuração do autor (RN-OC-013), com a URL de callback inserida pelo sistema. */
export function SetupGuide({ source, vars, title = 'Como configurar este conector' }: { source: string; vars?: GuideVars; title?: string }) {
  return (
    <section className="grid min-w-0 gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)]/75 px-4 py-3">
      <p className="flex items-center gap-2 text-[13px] font-semibold text-[var(--title)]">
        <Wrench className="h-3.5 w-3.5" aria-hidden="true" /> {title}
      </p>
      <Markdown source={source} vars={vars} />
    </section>
  );
}

/** Aba "Guia": vídeo, como usar e como configurar. */
export function ConnectorGuides({
  name,
  setupGuide,
  usageGuide,
  videoUrl,
  vars,
}: {
  name: string;
  setupGuide?: string | null;
  usageGuide?: string | null;
  videoUrl?: string | null;
  vars?: GuideVars;
}) {
  return (
    <div className="grid min-w-0 max-w-3xl gap-6">
      {embedAllowed(videoUrl) && (
        <section className="grid gap-2">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-[var(--title)]">
            <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" /> Apresentação
          </p>
          <ConnectorVideo src={videoUrl} title={`Apresentação do conector ${name}`} />
        </section>
      )}
      {usageGuide && (
        <section className="grid gap-2">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-[var(--title)]">
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" /> Como usar
          </p>
          <Markdown source={usageGuide} vars={vars} />
        </section>
      )}
      {setupGuide && <SetupGuide source={setupGuide} vars={vars} />}
      <p className="text-[12px] text-[var(--muted)]">Conteúdo escrito pelo autor do conector e revisado na aprovação do catálogo.</p>
    </div>
  );
}

export function hasGuides(t: { setupGuide?: string | null; usageGuide?: string | null; videoUrl?: string | null } | null | undefined) {
  return Boolean(t && (t.setupGuide || t.usageGuide || embedAllowed(t.videoUrl)));
}
