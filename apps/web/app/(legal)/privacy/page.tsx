import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Política de Privacidade',
  description: 'Como o Plugway trata dados de conta, conexões e integrações com o Google.',
};

export default function PrivacyPage() {
  return (
    <article className="space-y-8">
      <h1 className="section-title">Política de Privacidade</h1>
      <section>
        <h2 className="text-xl font-semibold text-[var(--title)]">Quem opera o Plugway</h2>
        <p className="mt-2">O Plugway é operado pela Lecabe Tech Company. Esta política explica como tratamos dados pessoais ao disponibilizar a plataforma e seus conectores.</p>
      </section>

      <section>
        <h2 className="text-xl font-semibold text-[var(--title)]">Dados que tratamos</h2>
        <p className="mt-2">Tratamos dados de cadastro e autenticação, configurações de conectores, permissões, credenciais e metadados operacionais, como horário, duração e resultado das chamadas. Esses dados permitem operar a conta, executar integrações, proteger o serviço e investigar falhas.</p>
      </section>

      <section>
        <h2 className="text-xl font-semibold text-[var(--title)]">Dados das APIs do Google</h2>
        <p className="mt-2">Ao autorizar um conector Google, o Plugway recebe tokens OAuth e acessa apenas os recursos permitidos pelos escopos concedidos. Conforme o conector e a ação solicitada, isso pode envolver eventos e calendários, documentos, planilhas, apresentações, arquivos vinculados à integração, tarefas, contatos e espaços ou mensagens do Chat.</p>
      </section>

      <section>
        <h2 className="text-xl font-semibold text-[var(--title)]">Uso e compartilhamento dos dados do Google</h2>
        <p className="mt-2">O Plugway usa os dados para executar as ações que você solicita por meio dos conectores, como consultar ou atualizar um recurso. A resposta pode ser encaminhada ao cliente ou agente que você configurou para executar a chamada. O uso e a transferência de informações recebidas das APIs do Google seguem a <a className="underline" href="https://developers.google.com/terms/api-services-user-data-policy">Política de Dados de Usuários dos Serviços de API do Google</a>, incluindo os requisitos de Uso Limitado.</p>
      </section>

      <section>
        <h2 className="text-xl font-semibold text-[var(--title)]">Armazenamento e controle</h2>
        <p className="mt-2">Os tokens OAuth são armazenados de forma criptografada. O histórico operacional mantém metadados das chamadas por 30 dias. Você pode desconectar o conector no Plugway e revogar o acesso na <a className="underline" href="https://myaccount.google.com/connections">sua conta Google</a>. Para solicitar acesso, correção ou exclusão de dados pessoais, escreva para <a className="underline" href="mailto:contato@lecabe.com.br">contato@lecabe.com.br</a>.</p>
      </section>
    </article>
  );
}
