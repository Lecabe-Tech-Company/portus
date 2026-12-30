'use client';

import { useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { isReadOperation, plural } from '@/components/rest-apis/model';
import { api, errorMessage } from '@/lib/api';
import { slugify } from '@/lib/hooks';
import type { ApiImportPreviewResponse, ImportedOperationPreview } from '@/lib/types';

const SLUG_MAX = 40;

export type PreviewSource =
  | { mode: 'official'; slug: string }
  | { mode: 'url'; url: string; headers?: Record<string, string> }
  | { mode: 'document'; content: string };

export interface ApiIdentity {
  name: string;
  slug: string;
  description: string;
  baseUrl: string;
}

/** Primeiro identificador livre: "omie", "omie-2", "omie-3". */
function numbered(slug: string, used: ReadonlySet<string>) {
  let candidate = slug;
  for (let index = 2; used.has(candidate); index++) {
    const suffix = `-${index}`;
    candidate = `${slug.slice(0, SLUG_MAX - suffix.length).replace(/-+$/, '')}${suffix}`;
  }
  return candidate;
}

/** Leitura da documentação e escolha do que entra: o rascunho da API antes de ser salva. */
export function useImportPreview(takenSlugs: string[] = []) {
  const [preview, setPreview] = useState<ApiImportPreviewResponse | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [error, setError] = useState('');
  // O portal lista as especificações uma vez; trocar de seção não pode apagar as outras.
  const [specs, setSpecs] = useState<{ url: string; label: string }[]>([]);
  const [discoveryHeaders, setDiscoveryHeaders] = useState<Record<string, string>>();
  const [identity, setIdentity] = useState<ApiIdentity>({ name: '', slug: '', description: '', baseUrl: '' });
  const [slugTouched, setSlugTouched] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [slugs, setSlugs] = useState<Record<string, string>>({});

  async function read(source: PreviewSource, label: string, keepSpecs = false) {
    setReading(label);
    setError('');
    try {
      const data = await api.post<ApiImportPreviewResponse>('/rest-endpoints/import/preview', source);
      const { name, slug, description, baseUrl } = data.serviceSuggestion;
      setPreview(data);
      setSpecs((current) => ((data.discoveredSpecs?.length ?? 0) > 1 ? data.discoveredSpecs! : keepSpecs ? current : []));
      setDiscoveryHeaders(source.mode === 'url' ? source.headers : undefined);
      setIdentity({ name, slug: numbered(slug, new Set(takenSlugs)), description, baseUrl: data.servers[0] ?? baseUrl ?? '' });
      setSlugTouched(false);
      setSelected(new Set(data.operations.filter((operation) => operation.compatible && isReadOperation(operation)).map((operation) => operation.key)));
      setSlugs({});
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    } finally {
      setReading(null);
    }
  }

  const slugOf = (operation: ImportedOperationPreview) => (slugs[operation.key] ?? operation.slug).trim().toLowerCase();
  const picked = useMemo(() => preview?.operations.filter((operation) => selected.has(operation.key)) ?? [], [preview, selected]);
  const conflicts = useMemo(() => {
    const seen = new Set<string>();
    const repeated = new Set<string>();
    for (const operation of picked) {
      const slug = (slugs[operation.key] ?? operation.slug).trim().toLowerCase();
      if (seen.has(slug)) repeated.add(slug);
      seen.add(slug);
    }
    return repeated;
  }, [picked, slugs]);
  const inConflict = (operation: ImportedOperationPreview) => selected.has(operation.key) && conflicts.has(slugOf(operation));

  function toggle(operations: ImportedOperationPreview[], on: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      for (const operation of operations) {
        if (on && operation.compatible) next.add(operation.key);
        else next.delete(operation.key);
      }
      return next;
    });
  }

  function rename(patch: Partial<ApiIdentity>) {
    if ('slug' in patch) setSlugTouched(true);
    setIdentity((current) => ({ ...current, ...patch, ...('name' in patch && !slugTouched ? { slug: slugify(patch.name ?? '') } : {}) }));
  }

  /** Mantém o primeiro de cada identificador repetido e numera os outros. */
  function resolveConflicts() {
    const used = new Set(picked.filter((operation) => !conflicts.has(slugOf(operation))).map(slugOf));
    const next = { ...slugs };
    for (const operation of picked) {
      const slug = slugOf(operation);
      if (!conflicts.has(slug)) continue;
      next[operation.key] = numbered(slug, used);
      used.add(next[operation.key]);
    }
    setSlugs(next);
    toast.success('Identificadores repetidos ajustados.');
  }

  /** Grava o modelo da API. As instâncias vêm depois. */
  async function save() {
    if (!preview) return null;
    const { docsUrl, sourceFormat } = preview.serviceSuggestion;
    const saved = await api.post<{ id: string; name: string; slug: string }>('/rest-api-definitions', {
      name: identity.name.trim(),
      slug: identity.slug.trim().toLowerCase(),
      description: identity.description.trim(),
      baseUrl: identity.baseUrl.trim(),
      docsUrl,
      sourceFormat,
      headerFields: preview.authSchemes.flatMap((scheme) => (scheme.headerName ? [{ name: scheme.headerName, prefix: scheme.prefix }] : [])),
      operations: picked.map((operation) => {
        const { name, description, method, path, urlParams, inputSchema, outputSchema } = operation;
        return { slug: slugOf(operation), name, description, method, path, urlParams, inputSchema, outputSchema };
      }),
    });
    toast.success(`${identity.name.trim()} importada com ${plural(picked.length, 'endpoint', 'endpoints')}.`);
    return saved;
  }

  return {
    preview, reading, error, setError, read, specs, discoveryHeaders, identity, rename, selected, picked, toggle, slugOf, inConflict,
    conflictCount: picked.filter(inConflict).length, resolveConflicts, save,
    setSlug: (key: string, slug: string) => setSlugs((current) => ({ ...current, [key]: slug.toLowerCase() })),
    reset: () => { setPreview(null); setError(''); },
  };
}

export type ImportPreview = ReturnType<typeof useImportPreview>;
