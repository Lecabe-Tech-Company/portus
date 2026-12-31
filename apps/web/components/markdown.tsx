import { Fragment, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Markdown seguro para guias de conector (RN-OC-012).
 * Gera só elementos React: nenhum HTML do texto é interpretado (sem dangerouslySetInnerHTML).
 * Links só com https: ou mailto:, abertos em nova aba com noopener/noreferrer; outros viram texto.
 * Suporta: títulos (#, ##, ###), parágrafos, listas (- * 1.), blocos ``` e código `inline`,
 * **negrito**, *itálico* / _itálico_ e [texto](url). Marcadores {{nome}} são trocados por `vars`.
 */
export function Markdown({ source, vars = {}, className }: { source: string; vars?: Record<string, string | null | undefined>; className?: string }) {
  const text = source.replace(/\{\{\s*([A-Za-z]+)\s*\}\}/g, (match, name: string) => vars[name] ?? match);
  return <div className={cn('grid min-w-0 gap-2.5 text-[13px] leading-relaxed text-[var(--text)] [overflow-wrap:anywhere]', className)}>{blocks(text)}</div>;
}

export function safeHref(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'mailto:' ? url.href : null;
  } catch {
    return null;
  }
}

function blocks(text: string): ReactNode[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.trimStart().startsWith('```')) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) body.push(lines[i++]);
      i++;
      out.push(
        <pre key={out.length} className="code-block overflow-x-auto whitespace-pre rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[12px]">
          {body.join('\n')}
        </pre>,
      );
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const cls = level === 1 ? 'text-[15px]' : level === 2 ? 'text-[14px]' : 'text-[13px]';
      out.push(
        <p key={out.length} role="heading" aria-level={level + 2} className={cn('font-semibold text-[var(--title)]', cls)}>
          {inline(heading[2])}
        </p>,
      );
      i++;
      continue;
    }
    const listItem = /^\s*(?:[-*]|(\d+)[.)])\s+(.*)$/;
    const first = listItem.exec(line);
    if (first) {
      const ordered = Boolean(first[1]);
      const items: string[] = [];
      for (let m = listItem.exec(lines[i]); i < lines.length && m && Boolean(m[1]) === ordered; m = listItem.exec(lines[++i] ?? '')) {
        items.push(m[2]);
      }
      const List = ordered ? 'ol' : 'ul';
      out.push(
        <List key={out.length} className={cn('grid gap-1 pl-5', ordered ? 'list-decimal' : 'list-disc')}>
          {items.map((item, idx) => <li key={idx}>{inline(item)}</li>)}
        </List>,
      );
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,3}\s|```|\s*(?:[-*]|\d+[.)])\s)/.test(lines[i])) para.push(lines[i++].trim());
    out.push(<p key={out.length}>{inline(para.join(' '))}</p>);
  }
  return out;
}

const INLINE = /(`[^`]+`)|(\[[^\]]+\]\([^)\s]+\))|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*|_[^_\s][^_]*_)/;

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m) {
      out.push(rest);
      break;
    }
    if (m.index) out.push(rest.slice(0, m.index));
    const token = m[0];
    const key = out.length;
    if (m[1]) out.push(<code key={key} className="code-block rounded bg-[var(--surface)] px-1 py-0.5 text-[12px] [overflow-wrap:anywhere]">{token.slice(1, -1)}</code>);
    else if (m[2]) {
      const [, label, url] = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token)!;
      const href = safeHref(url);
      out.push(
        href ? (
          <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-[var(--accent-strong)] hover:underline">
            {label}
          </a>
        ) : (
          <Fragment key={key}>{label}</Fragment>
        ),
      );
    } else if (m[3]) out.push(<strong key={key} className="font-semibold text-[var(--title)]">{inline(token.slice(2, -2))}</strong>);
    else out.push(<em key={key}>{inline(token.slice(1, -1))}</em>);
    rest = rest.slice(m.index + token.length);
  }
  return out;
}
