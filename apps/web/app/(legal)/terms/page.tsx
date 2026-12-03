import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Termos de Serviço',
  description: 'Condições de uso do Plugway e de seus conectores.',
};

export default function TermsPage() {
  return (
    <article className="space-y-8">
      <h1 className="section-title">Termos de Serviço</h1>
      <section>
        <h2 className="text-xl font-semibold text-[var(--title)]">Serviço</h2>
        <p className="mt-2">O Plugway, operado pela Lecabe Tech Company, permite conectar ferramentas, APIs e agentes a serviços de terceiros. Ao usar a plataforma, você concorda com estes termos.</p>
      </section>

      <section>
        <h2 className="text-xl font-semibold text-[var(--title)]">Conta e permissões</h2>
        <p className="mt-2">Mantenha suas credenciais seguras e conceda acesso apenas aos recursos que você tem permissão para usar. Você pode consultar as permissões de cada integração e gerenciar suas conexões no Plugway.</p>
      </section>

      <section>
        <h2 className="text-xl font-semibold text-[var(--title)]">Uso da plataforma</h2>
        <p className="mt-2">Use o serviço de forma lícita e respeite os direitos de terceiros. É proibido acessar dados sem autorização, tentar burlar controles de segurança, distribuir código malicioso ou interferir na disponibilidade do serviço.</p>
      </section>

      <section>
        <h2 className="text-xl font-semibold text-[var(--title)]">Conectores e serviços de terceiros</h2>
        <p className="mt-2">Os serviços conectados seguem seus próprios termos, permissões e limites. Revise as ações que autoriza, especialmente aquelas que alteram ou excluem dados. A disponibilidade de um conector pode depender do serviço integrado.</p>
      </section>

      <section>
        <h2 className="text-xl font-semibold text-[var(--title)]">Privacidade e contato</h2>
        <p className="mt-2">A <Link className="underline" href="/privacy">Política de Privacidade</Link> explica como tratamos seus dados. Para dúvidas sobre estes termos, entre em contato pelo e-mail <a className="underline" href="mailto:contato@lecabe.com.br">contato@lecabe.com.br</a>.</p>
      </section>
    </article>
  );
}
