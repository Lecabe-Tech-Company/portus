'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Globe, ImagePlus, Package, RotateCcw, Trash2, Upload, Webhook } from 'lucide-react';
import { toast } from 'react-toastify';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { api, errorMessage } from '@/lib/api';
import type { Template, Transport } from '@/lib/types';
import { cn } from '@/lib/utils';

const ACCEPTED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/svg+xml',
  'image/webp',
  'image/avif',
]);

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  avif: 'image/avif',
};

const ACCEPT_ATTR = '.jpg,.jpeg,.png,.svg,.webp,.avif,image/jpeg,image/png,image/svg+xml,image/webp,image/avif';
const MAX_SERVER_BYTES = 512 * 1024;
const MAX_CLIENT_PICK_BYTES = 5 * 1024 * 1024;
const AUTO_RESIZE_MAX_DIM = 256;

function detectFormatBadge(dataUrl: string | null | undefined): string | null {
  if (!dataUrl) return null;
  const m = /^data:image\/([a-z0-9+.-]+);base64,/i.exec(dataUrl);
  if (!m) return null;
  const sub = m[1].toLowerCase();
  if (sub === 'svg+xml') return 'SVG';
  if (sub === 'jpeg' || sub === 'jpg') return 'JPG';
  return sub.toUpperCase();
}

function inferMime(file: File): string | null {
  const raw = file.type.toLowerCase().trim();
  if (raw && ACCEPTED_MIME_TYPES.has(raw)) {
    return raw === 'image/jpg' ? 'image/jpeg' : raw;
  }
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return EXT_TO_MIME[ext] ?? null;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo selecionado.'));
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Não foi possível ler o arquivo selecionado.'));
    };
    reader.readAsDataURL(file);
  });
}

function downscaleRasterImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const objUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objUrl);
      const scale = Math.min(1, AUTO_RESIZE_MAX_DIM / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const width = Math.max(1, Math.round((img.naturalWidth || AUTO_RESIZE_MAX_DIM) * scale));
      const height = Math.max(1, Math.round((img.naturalHeight || AUTO_RESIZE_MAX_DIM) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Não foi possível otimizar esta imagem no navegador.'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      // Tenta WebP primeiro (menor e mantém transparência); fallback para PNG.
      const webp = canvas.toDataURL('image/webp', 0.9);
      if (webp.startsWith('data:image/webp;base64,') && webp.length <= 700_000) {
        resolve(webp);
        return;
      }
      const png = canvas.toDataURL('image/png');
      if (png.length <= 700_000) {
        resolve(png);
        return;
      }
      const jpeg = canvas.toDataURL('image/jpeg', 0.88);
      resolve(jpeg);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      reject(new Error('Não foi possível decodificar esta imagem. Envie um arquivo de até 512 KB.'));
    };
    img.src = objUrl;
  });
}

async function processLogoFile(file: File): Promise<{ dataUrl: string; optimized: boolean }> {
  const mime = inferMime(file);
  if (!mime) {
    throw new Error('Formato não suportado. Use JPG, PNG, SVG, WebP ou AVIF.');
  }
  if (file.size === 0) {
    throw new Error('O arquivo selecionado está vazio.');
  }
  if (file.size > MAX_CLIENT_PICK_BYTES) {
    throw new Error('Imagem muito grande. Envie um arquivo de até 5 MB.');
  }
  if (mime === 'image/svg+xml') {
    if (file.size > MAX_SERVER_BYTES) {
      throw new Error('O arquivo SVG excede 512 KB. Reduza o tamanho do SVG antes de enviar.');
    }
    const raw = await readAsDataUrl(file);
    const comma = raw.indexOf(',');
    if (comma === -1) throw new Error('Falha ao ler o SVG.');
    return { dataUrl: `data:image/svg+xml;base64,${raw.slice(comma + 1)}`, optimized: false };
  }

  if (file.size <= MAX_SERVER_BYTES) {
    const raw = await readAsDataUrl(file);
    const comma = raw.indexOf(',');
    if (comma === -1) throw new Error('Falha ao ler a imagem.');
    return { dataUrl: `data:${mime};base64,${raw.slice(comma + 1)}`, optimized: false };
  }

  // Imagem raster acima de 512 KB: redimensiona automaticamente para 256×256.
  const resized = await downscaleRasterImage(file);
  return { dataUrl: resized, optimized: true };
}

const SIZE_MAP = {
  sm: { box: 'size-8', icon: 'h-4 w-4', pad: 'p-1' },
  md: { box: 'size-9', icon: 'h-4 w-4', pad: 'p-1' },
  lg: { box: 'size-12', icon: 'h-5 w-5', pad: 'p-1.5' },
} as const;

/**
 * Avatar de conector: exibe o logo enviado (JPG, PNG, SVG, WebP ou AVIF) com fallback
 * automático para o ícone do transporte.
 */
export function ConnectorLogo({
  logoUrl,
  name,
  transport,
  size = 'sm',
  className,
}: {
  logoUrl?: string | null;
  name: string;
  transport?: Transport | string;
  size?: keyof typeof SIZE_MAP;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [logoUrl]);

  const dims = SIZE_MAP[size];
  const builtin = transport === 'builtin';
  const Icon = builtin ? Webhook : transport === 'stdio' ? Package : Globe;

  if (logoUrl && !failed) {
    return (
      <span
        className={cn(
          'grid shrink-0 place-items-center overflow-hidden rounded-[var(--radius-control)] border border-[var(--logo-line)] bg-[var(--logo-tile)]',
          dims.box,
          dims.pad,
          className,
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={logoUrl}
          alt={`Logo de ${name}`}
          className="h-full w-full object-contain"
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      </span>
    );
  }

  return (
    <span
      className={cn(
        'grid shrink-0 place-items-center rounded-[var(--radius-control)]',
        dims.box,
        builtin ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]' : 'bg-[var(--surface-warm)] text-[var(--title)]',
        className,
      )}
    >
      <Icon className={dims.icon} aria-hidden="true" strokeWidth={1.75} />
    </span>
  );
}

/**
 * Campo reutilizável de upload de logo para conectores (catálogo e instalações).
 * Aceita clique ou drag-and-drop para JPG, PNG, SVG, WebP e AVIF.
 */
export function ConnectorLogoField({
  value,
  defaultLogoUrl,
  name = 'conector',
  transport = 'http',
  onChange,
  error,
  label = 'Logo do conector',
  hint,
}: {
  value: string | null;
  defaultLogoUrl?: string | null;
  name?: string;
  transport?: Transport | string;
  onChange: (next: string | null) => void;
  error?: string;
  label?: string;
  hint?: string;
}) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [infoNote, setInfoNote] = useState<string | null>(null);

  const effectiveLogo = value ?? defaultLogoUrl ?? null;
  const formatBadge = detectFormatBadge(effectiveLogo);
  const isCustomOverride = Boolean(value && defaultLogoUrl);
  const displayError = error ?? localError;

  async function handleFile(file: File | null | undefined) {
    if (!file) return;
    setProcessing(true);
    setLocalError(null);
    setInfoNote(null);
    try {
      const { dataUrl, optimized } = await processLogoFile(file);
      onChange(dataUrl);
      if (optimized) {
        setInfoNote('Imagem redimensionada automaticamente para otimizar o carregamento.');
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Não foi possível carregar esta imagem.');
    } finally {
      setProcessing(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-[13px] font-medium text-[var(--title)]">
          {label} <span className="font-normal text-[var(--muted)]">(opcional)</span>
        </label>
        {formatBadge && <Badge variant="outline">{formatBadge}</Badge>}
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void handleFile(e.dataTransfer.files?.[0]);
        }}
        className={cn(
          'flex flex-wrap items-center gap-3 rounded-[var(--radius-control)] border border-dashed p-3 transition-colors',
          dragging
            ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
            : displayError
              ? 'border-[var(--danger-border)] bg-[var(--danger-soft)]/30'
              : 'border-[var(--border)] bg-[var(--surface-muted)]/40',
        )}
      >
        <ConnectorLogo logoUrl={effectiveLogo} name={name || 'conector'} transport={transport} size="lg" />

        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-medium text-[var(--title)]">
            {value
              ? isCustomOverride
                ? 'Logo personalizado (sobrescreve o catálogo)'
                : 'Logo carregado'
              : defaultLogoUrl
                ? 'Usando logo padrão do catálogo'
                : 'Arraste uma imagem ou clique para enviar'}
          </p>
          <p className="mt-0.5 text-[11.5px] text-[var(--muted)]">
            {hint ?? 'JPG, PNG, SVG, WebP ou AVIF · até 512 KB (raster maior é otimizado automaticamente).'}
          </p>
          {infoNote && <p className="mt-1 text-[11.5px] text-[var(--accent-strong)]">{infoNote}</p>}
        </div>

        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={ACCEPT_ATTR}
          className="sr-only"
          onChange={(e) => void handleFile(e.target.files?.[0])}
        />

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            loading={processing}
            onClick={() => inputRef.current?.click()}
          >
            {effectiveLogo ? <ImagePlus className="h-3.5 w-3.5" /> : <Upload className="h-3.5 w-3.5" />}
            {value ? 'Trocar' : defaultLogoUrl ? 'Personalizar' : 'Enviar logo'}
          </Button>

          {value && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
              onClick={() => {
                setLocalError(null);
                setInfoNote(null);
                onChange(null);
              }}
            >
              {defaultLogoUrl ? <RotateCcw className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}
              {defaultLogoUrl ? 'Usar padrão' : 'Remover'}
            </Button>
          )}
        </div>
      </div>

      {displayError && (
        <p role="alert" className="text-[12px] text-[var(--danger)]">
          {displayError}
        </p>
      )}
    </div>
  );
}

/**
 * Diálogo para administradores atualizarem o logo de um conector publicado no catálogo.
 */
export function TemplateLogoDialog({
  template,
  onClose,
  onSaved,
}: {
  template: Template;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [logoUrl, setLogoUrl] = useState<string | null>(template.logoUrl ?? null);
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.patch(`/admin/templates/${template.id}/logo`, { logoUrl });
      toast.success(logoUrl ? 'Logo do conector atualizado.' : 'Logo removido.');
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setSaving(false);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm">
        <form onSubmit={save} className="flex min-h-0 flex-col">
          <DialogHeader>
            <div>
              <DialogTitle>Logo · {template.name}</DialogTitle>
              <DialogDescription>
                Exibido no catálogo e herdado pelas instalações deste conector que não definirem logo próprio.
              </DialogDescription>
            </div>
          </DialogHeader>
          <DialogBody>
            <ConnectorLogoField
              value={logoUrl}
              name={template.name}
              transport={template.transport}
              onChange={setLogoUrl}
            />
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={saving}>
              Salvar logo
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
