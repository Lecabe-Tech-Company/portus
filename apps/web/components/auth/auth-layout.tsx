import Link from 'next/link';
import { Logo } from '@/components/brand';

function BrandPanel() {
  const mcps = [
    ['github', 26, 'ok'],
    ['postgres', 4, 'ok'],
    ['notion', 12, 'ok'],
    ['linear', 18, 'auth'],
  ] as const;
  return (
    <aside className="ink relative hidden flex-col overflow-hidden lg:flex lg:w-1/2">
      <div className="dot-grid fade-bottom absolute inset-0" aria-hidden="true" />
      <div className="glow-violet absolute inset-0" aria-hidden="true" />

      <div className="relative z-10 p-10">
        <Logo tone="light" />
      </div>

      <div className="relative z-10 flex flex-1 items-center justify-center px-10">
        <div className="w-full max-w-md animate-[float_7s_ease-in-out_infinite] rounded-[16px] border border-white/10 bg-[#13112b]/80 backdrop-blur motion-reduce:animate-none">
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
            <span className="text-[12px] font-medium text-white/80">Seu hub</span>
            <span className="code-block text-[11px] text-white/40">/mcp</span>
          </div>
          <ul className="divide-y divide-white/5">
            {mcps.map(([name, tools, status]) => (
              <li key={name} className="flex items-center justify-between px-5 py-3">
                <span className="code-block text-[12.5px] text-white/85">{name}</span>
                <span className="flex items-center gap-3">
                  <span className="text-[11.5px] text-white/40">{tools} tools</span>
                  {status === 'ok' ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/10 px-2 py-0.5 text-[11px] text-emerald-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" /> Saudável
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/10 px-2 py-0.5 text-[11px] text-amber-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" /> Autorizar
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <div className="border-t border-white/10 px-5 py-3 code-block text-[11.5px] text-[#a79fff]">
            2 tools no agente · 60 tools atrás delas
          </div>
        </div>
      </div>

      <div className="relative z-10 px-10 pb-10">
        <p className="max-w-sm text-[22px] font-semibold leading-tight tracking-[-0.02em] text-white">Todos os seus MCPs. Um endpoint.</p>
        <p className="mt-2 max-w-sm text-sm leading-relaxed text-white/60">
          Instale uma vez, libere por credencial e use em qualquer agente sem lotar o contexto.
        </p>
      </div>
    </aside>
  );
}

export function AuthLayout({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen bg-[var(--background)]">
      <BrandPanel />
      <div className="flex w-full flex-col px-6 py-8 sm:px-10 lg:w-1/2 lg:px-16 xl:px-24">
        <div className="flex items-center justify-between">
          <span className="lg:hidden">
            <Logo />
          </span>
          <Link href="/" className="ml-auto rounded-sm text-[13px] text-[var(--muted)] transition-colors hover:text-[var(--title)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]">
            Voltar ao site
          </Link>
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em] text-[var(--title)]">{title}</h1>
          {description && <p className="mt-2 text-[14px] leading-6 text-[var(--muted)]">{description}</p>}
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-8 text-center text-[13.5px] text-[var(--muted)]">{footer}</div>}
        </div>
      </div>
    </div>
  );
}
