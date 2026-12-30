import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalDocument, type LegalSection } from '@/components/legal/legal-document';

export const metadata: Metadata = {
  title: 'Termos de Serviço',
  description: 'Condições de uso do Plugway e de seus conectores.',
};

const SECTIONS: LegalSection[] = [
  {
    id: 'servico',
    title: 'Serviço',
    body: <>O Plugway, operado pela Lecabe Tech Company, permite conectar ferramentas, APIs e agentes a serviços de terceiros. Ao usar a plataforma, você concorda com estes termos.</>,
  },
  {
    id: 'conta-e-permissoes',
    title: 'Conta e permissões',
    body: <>Mantenha suas credenciais seguras e conceda acesso apenas aos recursos que você tem permissão para usar. Você pode consultar as permissões de cada integração e gerenciar suas conexões no Plugway.</>,
  },
  {
    id: 'uso-da-plataforma',
    title: 'Uso da plataforma',
    body: <>Use o serviço de forma lícita e respeite os direitos de terceiros. É proibido acessar dados sem autorização, tentar burlar controles de segurança, distribuir código malicioso ou interferir na disponibilidade do serviço.</>,
  },
  {
    id: 'conectores-e-servicos-de-terceiros',
    title: 'Conectores e serviços de terceiros',
    body: <>Os serviços conectados seguem seus próprios termos, permissões e limites. Revise as ações que autoriza, especialmente aquelas que alteram ou excluem dados. A disponibilidade de um conector pode depender do serviço integrado.</>,
  },
  {
    id: 'privacidade-e-contato',
    title: 'Privacidade e contato',
    body: <>A <Link href="/privacy">Política de Privacidade</Link> explica como tratamos seus dados. Para dúvidas sobre estes termos, entre em contato pelo e-mail <a href="mailto:contato@lecabe.com.br">contato@lecabe.com.br</a>.</>,
  },
];

export default function TermsPage() {
  return <LegalDocument title="Termos de Serviço" current="/terms" sections={SECTIONS} />;
}
