import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { AgentNetwork } from '@/components/auth/agent-network';
import { Logo } from '@/components/brand';

/**
 * Tela de entrada: a tarefa à esquerda e, no computador, o painel que mostra o que o Plugway faz.
 * No celular fica só a tarefa.
 */
export function AuthLayout({ title, description, icon: Icon, children, footer }: {
  title: string;
  description?: ReactNode;
  /** Para telas de aviso, sem formulário. */
  icon?: LucideIcon;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="grid min-h-dvh bg-[var(--background)] lg:grid-cols-[minmax(400px,5fr)_7fr]">
      <div className="flex min-w-0 flex-col px-4 py-6 sm:px-8 lg:min-h-dvh lg:py-8">
        <header><Logo /></header>
        <main className="grid flex-1 place-items-center py-10 max-lg:items-start max-lg:pt-14">
          <section aria-labelledby="auth-title" className="w-full max-w-[440px] motion-safe:animate-[fade-in_240ms_ease-out] lg:max-w-[360px]">
            {Icon && (
              <span className="mb-6 grid size-14 place-items-center rounded-2xl bg-[var(--tile)] text-[var(--title)]">
                <Icon className="size-6" strokeWidth={1.75} aria-hidden="true" />
              </span>
            )}
            <h1 id="auth-title" className="text-balance text-[32px] leading-9 text-[var(--title)] sm:text-[40px] sm:leading-[44px]">{title}</h1>
            {description && <p className="mt-4 text-[15px] leading-6 [overflow-wrap:anywhere]">{description}</p>}
            {children && <div className="mt-6">{children}</div>}
            {footer && <p className="mt-6 flex flex-wrap items-center gap-x-2 text-[13px] text-[var(--muted)]">{footer}</p>}
          </section>
        </main>
        <nav aria-label="Informações legais" className="flex gap-4 text-[13px] text-[var(--muted)]">
          <Link href="/terms" className="inline-flex min-h-10 items-center hover:text-[var(--title)] hover:underline">Termos</Link>
          <Link href="/privacy" className="inline-flex min-h-10 items-center hover:text-[var(--title)] hover:underline">Privacidade</Link>
        </nav>
      </div>

      <aside aria-hidden="true" className="sticky top-4 my-4 mr-4 hidden h-[calc(100dvh-32px)] flex-col justify-between gap-8 overflow-hidden rounded-3xl bg-[var(--graphite)] p-8 text-[#F4F1EC] lg:flex xl:p-12 [[data-theme=dark]_&]:bg-[var(--tile)]">
        <p className="display max-w-[14ch] text-balance text-[40px] leading-[44px] xl:text-[48px] xl:leading-[52px]">Um endereço para todos os seus agentes.</p>
        <AgentNetwork className="mx-auto max-h-[440px] min-h-[240px] w-full max-w-[880px] flex-1" />
        <p className="max-w-[480px] text-balance text-[14px] text-[#B9B2A6]">Você conecta os sistemas uma vez e escolhe o que cada agente pode usar.</p>
      </aside>
    </div>
  );
}

/** Link de troca entre as telas de entrada, com altura de toque. */
export function AuthLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="inline-flex min-h-10 items-center text-[14px] font-[475] text-[var(--accent-strong)] underline-offset-4 hover:underline">{children}</Link>;
}
