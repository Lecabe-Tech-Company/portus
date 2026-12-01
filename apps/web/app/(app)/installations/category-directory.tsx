'use client';

import { ChevronLeft, ChevronRight, ListFilter, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, IconButton } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

export function searchText(text: string) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').trim();
}

type DirectoryProps = {
  categories: [string, number][];
  total: number;
  value: string | null;
  onChange: (category: string | null) => void;
};

export function CategoryDirectory({ categories, total, value, onChange }: DirectoryProps) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(5);
  const initialIndex = useRef(categories.findIndex(([name]) => name === value));
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function measure() {
      const el = root.current;
      if (!el || !el.offsetWidth) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      // In a mobile sheet the body scrolls independently of the catalog.
      const pageSize = el.closest('[role="dialog"]') ? 8 : Math.max(2, Math.min(18, Math.floor((window.innerHeight - top - 174) / 36)));
      setSize(pageSize);
      if (initialIndex.current >= 0) {
        setPage(Math.floor(initialIndex.current / pageSize));
        initialIndex.current = -1;
      }
    }
    measure();
    const observer = new ResizeObserver(measure);
    if (root.current) observer.observe(root.current);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, []);

  const term = searchText(query);
  const matches = categories.filter(([name]) => searchText(name).includes(term));
  const pages = Math.ceil(matches.length / size);
  const current = Math.min(page, Math.max(0, pages - 1));
  const start = current * size;
  const visible = matches.slice(start, start + size);

  function choose(name: string | null) {
    setQuery('');
    setPage(name === null ? 0 : Math.floor(categories.findIndex(([category]) => name === category) / size));
    onChange(name);
  }

  return (
    <div ref={root} className="min-w-0">
      <label className="relative mb-2 block">
        <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--muted)]" />
        <Input type="search" aria-label="Buscar categoria" placeholder="Buscar categoria" className="h-10 pl-8 xl:h-8" value={query}
          onChange={(event) => { setQuery(event.target.value); setPage(0); }} />
      </label>
      <button type="button" aria-label={value ? `Limpar categoria: ${value}` : 'Todas as categorias'}
        title={value ?? undefined} onClick={() => choose(null)}
        className="mb-1 flex min-h-10 w-full items-center gap-2 rounded-md bg-[var(--accent)] px-2.5 text-left text-sm font-medium text-[var(--on-accent)] focus-visible:outline-[var(--focus-ring)] xl:min-h-8">
        <span className="min-w-0 flex-1 truncate">{value ?? 'Todas as categorias'}</span>
        {value ? <X aria-hidden="true" className="size-4 shrink-0" /> : <span className="tabular-nums">{total}</span>}
      </button>
      <ul aria-label="Lista de categorias">
        {visible.map(([name, count]) => (
          <li key={name}>
            <button type="button" aria-pressed={value === name} onClick={() => choose(name)} title={name}
              className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-[var(--text)] transition-colors hover:bg-[var(--surface-muted)] focus-visible:outline-[var(--focus-ring)] aria-pressed:bg-[var(--surface-muted)] aria-pressed:font-semibold xl:min-h-9">
              <span className="min-w-0 [overflow-wrap:anywhere] xl:truncate">{name}</span>
              <span className="min-w-6 shrink-0 rounded-full bg-[var(--surface-muted)] px-1.5 text-center text-xs font-semibold tabular-nums">{count}</span>
            </button>
          </li>
        ))}
      </ul>
      {!matches.length && <p role="status" className="p-2 text-sm text-[var(--muted)]">{query ? 'Nenhuma categoria com esse nome.' : 'Nenhuma categoria disponível.'}</p>}
      {matches.length > 0 && (
        <nav aria-label="Páginas de categorias" className="mt-1 flex items-center gap-1 border-t border-[var(--border)] pt-1">
          <span aria-live="polite" className="mr-auto pl-1 text-xs tabular-nums text-[var(--muted)]">{start + 1}–{start + visible.length} de {matches.length}</span>
          <IconButton type="button" aria-label="Categorias anteriores" disabled={current === 0} onClick={() => setPage(current - 1)}><ChevronLeft /></IconButton>
          <IconButton type="button" aria-label="Próximas categorias" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}><ChevronRight /></IconButton>
        </nav>
      )}
    </div>
  );
}

export function MobileCategoryDirectory(props: DirectoryProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="h-11 min-w-0 justify-start sm:h-10 xl:hidden" title={props.value ?? undefined}>
          <ListFilter aria-hidden="true" /><span className="truncate">{props.value ?? 'Categorias'}</span>
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader><DialogTitle>Categorias do catálogo</DialogTitle></DialogHeader>
        <DialogBody><CategoryDirectory {...props} onChange={(name) => { props.onChange(name); setOpen(false); }} /></DialogBody>
      </DialogContent>
    </Dialog>
  );
}
