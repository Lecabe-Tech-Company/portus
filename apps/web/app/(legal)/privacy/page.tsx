import type { Metadata } from 'next';
import { LegalDocument, type LegalSection } from '@/components/legal/legal-document';

export const metadata: Metadata = {
  title: 'Política de Privacidade',
  description: 'Como o Plugway trata dados de conta, conexões e integrações com o Google.',
};

const SECTIONS: LegalSection[] = [
  {
    id: 'quem-opera-o-plugway',
    title: 'Quem opera o Plugway',
    body: <>O Plugway é operado pela Lecabe Tech Company. Esta política explica como tratamos dados pessoais ao disponibilizar a plataforma e seus conectores.</>,
  },
  {
    id: 'dados-que-tratamos',
    title: 'Dados que tratamos',
    body: <>Tratamos dados de cadastro e autenticação, configurações de conectores, permissões, credenciais e metadados operacionais, como horário, duração e resultado das chamadas. Esses dados permitem operar a conta, executar integrações, proteger o serviço e investigar falhas.</>,
  },
  {
    id: 'dados-das-apis-do-google',
    title: 'Dados das APIs do Google',
    body: <>Ao autorizar um conector Google, o Plugway recebe tokens OAuth e acessa apenas os recursos permitidos pelos escopos concedidos. Conforme o conector e a ação solicitada, isso pode envolver eventos e calendários, documentos, planilhas, apresentações, arquivos vinculados à integração, tarefas, contatos e espaços ou mensagens do Chat.</>,
  },
  {
    id: 'uso-e-compartilhamento-dos-dados-do-google',
    title: 'Uso e compartilhamento dos dados do Google',
    body: <>O Plugway usa os dados para executar as ações que você solicita por meio dos conectores, como consultar ou atualizar um recurso. A resposta pode ser encaminhada ao cliente ou agente que você configurou para executar a chamada. O uso e a transferência de informações recebidas das APIs do Google seguem a <a href="https://developers.google.com/terms/api-services-user-data-policy">Política de Dados de Usuários dos Serviços de API do Google</a>, incluindo os requisitos de Uso Limitado.</>,
  },
  {
    id: 'armazenamento-e-controle',
    title: 'Armazenamento e controle',
    body: <>Os tokens OAuth são armazenados de forma criptografada. O histórico operacional mantém metadados das chamadas por 30 dias. Você pode desconectar o conector no Plugway e revogar o acesso na <a href="https://myaccount.google.com/connections">sua conta Google</a>. Para solicitar acesso, correção ou exclusão de dados pessoais, escreva para <a href="mailto:contato@lecabe.com.br">contato@lecabe.com.br</a>.</>,
  },
];

export default function PrivacyPage() {
  return <LegalDocument title="Política de Privacidade" current="/privacy" sections={SECTIONS} />;
}
