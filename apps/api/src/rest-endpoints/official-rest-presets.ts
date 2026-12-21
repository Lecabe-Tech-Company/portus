import { OMIE_CREDENTIAL_FIELDS, OMIE_ORIGIN, OMIE_READ_OPERATIONS, parseApiSpec } from '@plugway/core';

type Operation = readonly [
  id: string, label: string, path: string, query?: Record<string, 'string' | 'integer' | 'boolean'>,
  body?: Record<string, unknown>,
];
type Preset = {
  slug: string;
  name: string;
  category: string;
  summary: string;
  authentication: 'oauth2' | 'api-key' | 'bearer-token';
  docsUrl: string;
  baseUrl?: string;
  setup: string;
  header?: string;
  basic?: boolean;
  extraHeaders?: readonly string[];
  credentialFields?: readonly string[];
  operations: readonly Operation[];
};

// Use the published vendor paths. Per-tenant domains are filled in when reviewing the import.
const presets: Preset[] = [
  {
    slug: 'microsoft-graph', name: 'Microsoft 365 (Graph)', baseUrl: 'https://graph.microsoft.com/v1.0',
    category: 'Produtividade', summary: 'Consulte Outlook, OneDrive, Teams e o perfil da conta Microsoft 365.', authentication: 'oauth2',
    docsUrl: 'https://learn.microsoft.com/en-us/graph/overview',
    setup: 'Configure OAuth delegado no Microsoft Entra ID. Use User.Read, Mail.ReadBasic, Calendars.Read, Files.Read e Team.ReadBasic.All conforme os endpoints que importar.',
    operations: [
      ['perfil', 'Consultar meu perfil', '/me'], ['emails', 'Listar mensagens do Outlook', '/me/messages'],
      ['agenda', 'Listar eventos do Outlook', '/me/events'], ['arquivos', 'Listar arquivos do OneDrive', '/me/drive/root/children'],
      ['equipes', 'Listar minhas equipes no Teams', '/me/joinedTeams'],
    ],
  },
  {
    slug: 'microsoft-sharepoint', name: 'Microsoft SharePoint', baseUrl: 'https://graph.microsoft.com/v1.0',
    category: 'Produtividade', summary: 'Encontre sites do SharePoint e consulte suas listas e itens.', authentication: 'oauth2',
    docsUrl: 'https://learn.microsoft.com/en-us/graph/api/site-list-lists?view=graph-rest-1.0',
    setup: 'Configure OAuth delegado no Entra ID com Sites.Read.All e confirme a política de consentimento do tenant.',
    operations: [['site', 'Consultar site', '/sites/{site-id}'], ['listas', 'Listar listas do site', '/sites/{site-id}/lists'], ['itens', 'Listar itens de uma lista', '/sites/{site-id}/lists/{list-id}/items']],
  },
  {
    slug: 'n8n', name: 'n8n Public API', docsUrl: 'https://docs.n8n.io/api/authentication/', header: 'X-N8N-API-KEY',
    category: 'Automação', summary: 'Liste os workflows disponíveis na sua instância do n8n.', authentication: 'api-key',
    setup: 'Informe a URL da sua instância até /api/v1. Gere uma chave de API do n8n com acesso de leitura aos workflows e informe-a no cabeçalho secreto sugerido.',
    operations: [['workflows', 'Listar workflows do n8n', '/workflows', { limit: 'integer', cursor: 'string', active: 'boolean' }]],
  },
  {
    slug: 'atlassian-jira', name: 'Atlassian Jira Cloud', baseUrl: 'https://api.atlassian.com/ex/jira',
    category: 'Projetos', summary: 'Liste os projetos do Jira e consulte issues por ID ou chave.', authentication: 'oauth2',
    docsUrl: 'https://developer.atlassian.com/cloud/jira/platform/rest/v3/intro/',
    setup: 'Use OAuth 2.0 3LO com read:jira-work. Informe o cloudId retornado por accessible-resources após autorizar a conta Atlassian.',
    operations: [['projetos', 'Listar projetos do Jira', '/{cloudId}/rest/api/3/project/search', { startAt: 'integer', maxResults: 'integer' }], ['issue', 'Consultar issue do Jira', '/{cloudId}/rest/api/3/issue/{issueIdOrKey}']],
  },
  {
    slug: 'atlassian-confluence', name: 'Atlassian Confluence Cloud', baseUrl: 'https://api.atlassian.com/ex/confluence',
    category: 'Produtividade', summary: 'Encontre espaços e páginas da sua organização no Confluence.', authentication: 'oauth2',
    docsUrl: 'https://developer.atlassian.com/cloud/confluence/rest/v2/intro/',
    setup: 'Use OAuth 2.0 3LO com read:space:confluence e read:page:confluence. Informe o cloudId do site autorizado.',
    operations: [['espacos', 'Listar espaços do Confluence', '/{cloudId}/wiki/api/v2/spaces', { limit: 'integer', cursor: 'string' }], ['paginas', 'Listar páginas do Confluence', '/{cloudId}/wiki/api/v2/pages', { limit: 'integer', cursor: 'string' }]],
  },
  {
    slug: 'facebook-pages', name: 'Meta Facebook Pages', docsUrl: 'https://developers.facebook.com/docs/pages-api/',
    category: 'Redes sociais', summary: 'Liste páginas autorizadas no Facebook e consulte suas publicações.', authentication: 'bearer-token',
    setup: 'Use https://graph.facebook.com seguido da versão da Graph API do seu app. Para listar páginas, autorize pages_show_list. Para consultar publicações, use um token da Página com pages_read_engagement.',
    operations: [['paginas', 'Listar páginas autorizadas no Facebook', '/me/accounts', { limit: 'integer', after: 'string' }], ['publicacoes', 'Listar publicações de uma Página', '/{page-id}/published_posts', { limit: 'integer', after: 'string' }]],
  },
  {
    slug: 'instagram-business', name: 'Meta Instagram Business', docsUrl: 'https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/',
    category: 'Redes sociais', summary: 'Consulte mídias de contas profissionais do Instagram.', authentication: 'bearer-token',
    setup: 'Use https://graph.facebook.com seguido da versão da Graph API do app. Autorize instagram_basic e pages_read_engagement no fluxo com Facebook Login e informe o ID da conta profissional vinculada à Página.',
    operations: [['midias', 'Listar mídias do Instagram profissional', '/{ig-user-id}/media', { fields: 'string', limit: 'integer', after: 'string' }], ['midia', 'Consultar mídia do Instagram', '/{ig-media-id}', { fields: 'string' }]],
  },
  {
    slug: 'whatsapp-business', name: 'Meta WhatsApp Business', docsUrl: 'https://developers.facebook.com/docs/whatsapp/cloud-api/',
    category: 'Comunicação', summary: 'Consulte números e modelos de mensagem da sua conta do WhatsApp Business.', authentication: 'bearer-token',
    setup: 'Use https://graph.facebook.com seguido da versão da Graph API do app. Gere um token com whatsapp_business_management e acesso à conta WABA.',
    operations: [['telefones', 'Listar números da conta do WhatsApp', '/{waba-id}/phone_numbers'], ['modelos', 'Listar modelos de mensagem da conta', '/{waba-id}/message_templates', { limit: 'integer', after: 'string' }]],
  },
  {
    slug: 'linkedin-oidc', name: 'LinkedIn (perfil autorizado)', baseUrl: 'https://api.linkedin.com/v2',
    category: 'Redes sociais', summary: 'Consulte o perfil da pessoa que autorizou o acesso ao LinkedIn.', authentication: 'oauth2',
    docsUrl: 'https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2',
    setup: 'Ative Sign In with LinkedIn using OpenID Connect no app e configure OAuth com openid profile. Adicione email se precisar do e-mail consentido.',
    operations: [['perfil', 'Consultar meu perfil no LinkedIn', '/userinfo']],
  },
  {
    slug: 'google-drive-rest', name: 'Google Drive API', baseUrl: 'https://www.googleapis.com/drive/v3',
    category: 'Produtividade', summary: 'Busque arquivos do Drive e consulte seus metadados.', authentication: 'oauth2',
    docsUrl: 'https://developers.google.com/workspace/drive/api/reference/rest/v3/files/list',
    setup: 'Ative a Drive API e configure OAuth com drive.metadata.readonly para consultar metadados; valide a exigência de verificação do Google para o seu app.',
    operations: [['arquivos', 'Listar metadados de arquivos do Drive', '/files', { q: 'string', fields: 'string', pageSize: 'integer', pageToken: 'string' }], ['arquivo', 'Consultar metadados de arquivo do Drive', '/files/{fileId}', { fields: 'string' }]],
  },
  {
    slug: 'google-gmail-rest', name: 'Gmail API', baseUrl: 'https://gmail.googleapis.com/gmail/v1',
    category: 'Comunicação', summary: 'Busque mensagens, leia e-mails e liste marcadores do Gmail.', authentication: 'oauth2',
    docsUrl: 'https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list',
    setup: 'Ative a Gmail API e configure OAuth com gmail.readonly. Esse escopo é restrito e pode exigir verificação do app.',
    operations: [['mensagens', 'Listar mensagens do Gmail', '/users/me/messages', { q: 'string', maxResults: 'integer', pageToken: 'string' }], ['mensagem', 'Consultar mensagem do Gmail', '/users/me/messages/{id}', { format: 'string' }], ['marcadores', 'Listar marcadores do Gmail', '/users/me/labels']],
  },
  {
    slug: 'google-classroom-rest', name: 'Google Classroom API', baseUrl: 'https://classroom.googleapis.com/v1',
    category: 'Educação', summary: 'Consulte cursos e atividades no Google Classroom.', authentication: 'oauth2',
    docsUrl: 'https://developers.google.com/workspace/classroom/reference/rest/v1/courses/list',
    setup: 'Ative a Classroom API e configure OAuth com classroom.courses.readonly. Adicione classroom.coursework.me.readonly para tarefas do próprio aluno, quando necessário.',
    operations: [['cursos', 'Listar cursos no Classroom', '/courses', { pageSize: 'integer', pageToken: 'string' }], ['atividades', 'Listar atividades de um curso', '/courses/{courseId}/courseWork', { pageSize: 'integer', pageToken: 'string' }]],
  },
  {
    slug: 'salesforce-rest', name: 'Salesforce REST API', docsUrl: 'https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/intro_rest.htm',
    category: 'CRM', summary: 'Encontre objetos e consulte contas e oportunidades no Salesforce.', authentication: 'oauth2',
    setup: 'Informe a URL My Domain da organização seguida de /services/data/vNN.N de uma versão suportada. Use um app OAuth com o escopo api.',
    operations: [['objetos', 'Listar objetos disponíveis no Salesforce', '/sobjects'], ['conta', 'Consultar registro de conta no Salesforce', '/sobjects/Account/{recordId}'], ['oportunidade', 'Consultar oportunidade no Salesforce', '/sobjects/Opportunity/{recordId}']],
  },
  {
    slug: 'olist-erp', name: 'Olist ERP (Tiny) API v3', baseUrl: 'https://api.tiny.com.br/public-api/v3',
    category: 'Comércio', summary: 'Liste produtos, pedidos e contatos do Olist ERP.', authentication: 'oauth2',
    docsUrl: 'https://api-docs.erp.olist.com/documentacao/comecando/autenticacao',
    setup: 'Use um aplicativo próprio do ERP autorizado para os módulos necessários. Configure OAuth Authorization Code com escopo openid e o client do aplicativo Olist.',
    operations: [['produtos', 'Listar produtos do Olist ERP', '/produtos', { limit: 'integer', offset: 'integer' }], ['pedidos', 'Listar pedidos do Olist ERP', '/pedidos', { limit: 'integer', offset: 'integer' }], ['contatos', 'Listar contatos do Olist ERP', '/contatos', { limit: 'integer', offset: 'integer' }]],
  },
  {
    slug: 'stripe-rest', name: 'Stripe API', baseUrl: 'https://api.stripe.com/v1',
    category: 'Financeiro', summary: 'Consulte os produtos e preços cadastrados no Stripe.', authentication: 'api-key',
    docsUrl: 'https://docs.stripe.com/api',
    setup: 'Use uma chave de API restrita da Stripe com permissões de leitura de produtos e preços. Para validar, comece pelo ambiente de teste.',
    operations: [['produtos', 'Listar produtos na Stripe', '/products', { limit: 'integer', starting_after: 'string' }], ['precos', 'Listar preços na Stripe', '/prices', { limit: 'integer', starting_after: 'string' }]],
  },
  {
    slug: 'omie-erp', name: 'Omie ERP', baseUrl: `${OMIE_ORIGIN}/api/v1`,
    category: 'ERP e Contabilidade', summary: 'Consulte clientes, produtos, contas a pagar e contas a receber no Omie.', authentication: 'api-key',
    docsUrl: 'https://developer.omie.com.br/service-list/',
    setup: 'No Omie, copie o App Key e o App Secret do aplicativo da empresa. Informe-os nos dois campos secretos sugeridos na importação. O Plugway envia as credenciais no JSON do Omie. O agente pode informar pagina e registros_por_pagina, sem enviar credenciais.',
    credentialFields: OMIE_CREDENTIAL_FIELDS,
    operations: OMIE_READ_OPERATIONS.map(({ id, name, path }) => [id, name, path, undefined, {
      type: 'object', additionalProperties: false,
      properties: {
        pagina: { type: 'integer', minimum: 1, default: 1 },
        registros_por_pagina: { type: 'integer', minimum: 1, maximum: 50, default: 50 },
      },
    }]),
  },
  {
    slug: 'conta-azul', name: 'Conta Azul', baseUrl: 'https://api-v2.contaazul.com',
    category: 'ERP e Contabilidade', summary: 'Consulte vendas, categorias financeiras e centros de custo.', authentication: 'oauth2',
    docsUrl: 'https://developers.contaazul.com/auth',
    setup: 'Crie a aplicação no Portal do Desenvolvedor da Conta Azul. Configure OAuth Authorization Code no serviço REST com o Client ID, o Client Secret e a URI de callback que o Plugway mostrar. Autorize a empresa que será consultada.',
    operations: [['vendas', 'Buscar vendas da empresa', '/v1/venda/busca', { pagina: 'integer', tamanho_pagina: 'integer' }],
      ['venda', 'Consultar uma venda', '/v1/venda/{id}'],
      ['categorias', 'Listar categorias financeiras', '/v1/financeiro/categorias'],
      ['centros', 'Listar centros de custo', '/v1/financeiro/centros-de-custo']],
  },
  {
    slug: 'bling', name: 'Bling ERP', baseUrl: 'https://api.bling.com.br/Api/v3',
    category: 'ERP e Contabilidade', summary: 'Consulte produtos, contatos e pedidos de venda.', authentication: 'oauth2',
    docsUrl: 'https://developer.bling.com.br/referencia',
    setup: 'Cadastre um aplicativo no Bling com as permissões de consulta necessárias, registre a URI de callback do serviço REST e autorize a conta da empresa por OAuth 2.0.',
    operations: [['produtos', 'Listar produtos no Bling', '/produtos', { pagina: 'integer', limite: 'integer' }],
      ['contatos', 'Listar contatos no Bling', '/contatos', { pagina: 'integer', limite: 'integer' }],
      ['pedidos', 'Listar pedidos de venda no Bling', '/pedidos/vendas', { pagina: 'integer', limite: 'integer' }]],
  },
  {
    slug: 'asaas', name: 'Asaas', baseUrl: 'https://api.asaas.com/v3', header: 'access_token',
    category: 'Financeiro', summary: 'Consulte cobranças e clientes para conciliação e acompanhamento.', authentication: 'api-key',
    docsUrl: 'https://docs.asaas.com/reference/listar-cobrancas',
    setup: 'Gere uma chave no painel Asaas com permissões de leitura e salve-a no campo secreto access_token. Para homologação use https://api-sandbox.asaas.com/v3 e uma chave do sandbox. Configure User-Agent se exigido pela conta.',
    extraHeaders: ['User-Agent'],
    operations: [['cobrancas', 'Listar cobranças no Asaas', '/payments', { offset: 'integer', limit: 'integer', status: 'string', customer: 'string' }],
      ['cobranca', 'Consultar uma cobrança no Asaas', '/payments/{id}'],
      ['clientes', 'Listar clientes no Asaas', '/customers', { offset: 'integer', limit: 'integer' }]],
  },
  {
    slug: 'focus-nfe', name: 'Focus NFe', baseUrl: 'https://api.focusnfe.com.br/v2', basic: true,
    category: 'Fiscal', summary: 'Acompanhe o status de emissão de NF-e e NFC-e por referência.', authentication: 'api-key',
    docsUrl: 'https://doc.focusnfe.com.br/reference/autenticacao',
    setup: 'Copie o token do ambiente no painel da Focus NFe. Use HTTP Basic com o token como usuário e a senha vazia. Salve o valor Authorization no campo secreto. Em homologação use https://homologacao.focusnfe.com.br/v2 com o token correspondente.',
    operations: [['nfe', 'Consultar situação de uma NF-e', '/nfe/{referencia}'],
      ['nfce', 'Consultar situação de uma NFC-e', '/nfce/{referencia}']],
  },
  {
    slug: 'nuvemshop-rest', name: 'Nuvemshop', baseUrl: 'https://api.nuvemshop.com.br/2025-03',
    category: 'Comércio', summary: 'Consulte pedidos, produtos e clientes de uma loja Nuvemshop.', authentication: 'oauth2',
    docsUrl: 'https://nuvemshop.dev/api/authentication',
    extraHeaders: ['User-Agent'],
    setup: 'Crie e instale o aplicativo parceiro na loja. Use o ID da loja em storeId e grave o token em Authorization com prefixo Bearer. Preencha User-Agent com o nome e o e-mail de contato do aplicativo. Solicite as permissões de leitura dos recursos usados.',
    operations: [['pedidos', 'Listar pedidos da loja', '/{storeId}/orders', { page: 'integer', per_page: 'integer' }],
      ['pedido', 'Consultar pedido da loja', '/{storeId}/orders/{orderId}'],
      ['produtos', 'Listar produtos da loja', '/{storeId}/products', { page: 'integer', per_page: 'integer' }],
      ['clientes', 'Listar clientes da loja', '/{storeId}/customers', { page: 'integer', per_page: 'integer' }]],
  },
  {
    slug: 'vtex-oms', name: 'VTEX Orders', credentialFields: ['X-VTEX-API-AppKey', 'X-VTEX-API-AppToken'],
    category: 'Comércio', summary: 'Consulte pedidos e seus detalhes no OMS da VTEX.', authentication: 'api-key',
    docsUrl: 'https://developers.vtex.com/docs/api-reference/orders-api',
    setup: 'Informe https://SUA_CONTA.vtexcommercestable.com.br como URL base. Crie uma chave de aplicação no Admin VTEX com perfil de leitura de pedidos e salve AppKey e AppToken nos campos secretos sugeridos.',
    operations: [['pedidos', 'Listar pedidos na VTEX', '/api/oms/pvt/orders', { page: 'integer', per_page: 'integer' }],
      ['pedido', 'Consultar pedido na VTEX', '/api/oms/pvt/orders/{orderId}']],
  },
  {
    slug: 'gupy', name: 'Gupy Recrutamento', baseUrl: 'https://api.gupy.io/api/v1',
    category: 'RH e Recrutamento', summary: 'Acompanhe vagas e etapas do recrutamento por meio da API Gupy.', authentication: 'bearer-token',
    docsUrl: 'https://developers.gupy.io/reference/findjobs',
    setup: 'Peça ao administrador da empresa um token de integração com acesso às vagas. Informe Authorization com prefixo Bearer no campo secreto.',
    operations: [['vagas', 'Listar vagas publicadas ou em preparação', '/jobs', { name: 'string', status: 'string' }],
      ['candidaturas', 'Listar candidaturas de uma vaga', '/jobs/{jobId}/applications']],
  },
  {
    slug: 'factorial', name: 'Factorial RH', baseUrl: 'https://api.factorialhr.com/api/2026-10-01', header: 'x-api-key',
    category: 'RH e Recrutamento', summary: 'Consulte o cadastro de colaboradores no Factorial.', authentication: 'api-key',
    docsUrl: 'https://apidoc.factorialhr.com/reference/get_api-2026-10-01-resources-employees-employees',
    setup: 'Gere uma chave de API no Factorial com acesso de leitura ao recurso de colaboradores. Guarde-a no campo secreto x-api-key. Use only_active para limitar a consulta a colaboradores ativos.',
    operations: [['colaboradores', 'Listar colaboradores no Factorial', '/resources/employees/employees', { only_active: 'boolean', updated_at_gteq: 'string' }]],
  },
  {
    slug: 'bamboohr', name: 'BambooHR', basic: true,
    category: 'RH e Recrutamento', summary: 'Consulte o diretório corporativo publicado no BambooHR.', authentication: 'api-key',
    docsUrl: 'https://documentation.bamboohr.com/reference/get-employees-directory',
    setup: 'Use https://SUA_EMPRESA.bamboohr.com como URL base. Gere uma chave de API para uma conta com acesso ao diretório. Use HTTP Basic com a chave como usuário e x como senha, no campo secreto Authorization.',
    operations: [['diretorio', 'Consultar diretório da empresa', '/api/v1/employees/directory', { onlyCurrent: 'boolean' }]],
  },
  {
    slug: 'quickbooks-online', name: 'QuickBooks Online', baseUrl: 'https://quickbooks.api.intuit.com/v3/company',
    category: 'ERP e Contabilidade', summary: 'Consulte lançamentos, contas, clientes e faturas do QuickBooks Online.', authentication: 'oauth2',
    docsUrl: 'https://developer.intuit.com/app/developer/qbo/docs/api/accounting/all-entities/account',
    setup: 'Crie um app na Intuit, configure OAuth 2.0 com o escopo com.intuit.quickbooks.accounting e informe companyId (realmId). Para testes, use a empresa e a base sandbox na Intuit.',
    operations: [['conta', 'Consultar conta contábil', '/{companyId}/account/{id}'],
      ['cliente', 'Consultar cliente', '/{companyId}/customer/{id}'],
      ['fatura', 'Consultar fatura', '/{companyId}/invoice/{id}'],
      ['lancamento', 'Consultar lançamento contábil', '/{companyId}/journalentry/{id}']],
  },
  {
    slug: 'google-calendar-rest', name: 'Google Calendar API', baseUrl: 'https://www.googleapis.com/calendar/v3',
    category: 'Produtividade', summary: 'Consulte agendas e eventos para organizar compromissos da equipe.', authentication: 'oauth2',
    docsUrl: 'https://developers.google.com/workspace/calendar/api/v3/reference',
    setup: 'Ative a Calendar API no projeto Google Cloud. Use OAuth com calendar.readonly ou com escopos de leitura mais específicos para as operações escolhidas.',
    operations: [['agendas', 'Listar agendas da conta', '/users/me/calendarList', { pageToken: 'string' }],
      ['eventos', 'Listar eventos da agenda', '/calendars/{calendarId}/events', { timeMin: 'string', timeMax: 'string', pageToken: 'string' }]],
  },
  {
    slug: 'google-sheets-rest', name: 'Google Sheets API', baseUrl: 'https://sheets.googleapis.com/v4',
    category: 'Produtividade', summary: 'Consulte metadados de planilhas e dados de um intervalo.', authentication: 'oauth2',
    docsUrl: 'https://developers.google.com/workspace/sheets/api/reference/rest',
    setup: 'Ative a Sheets API no Google Cloud. Use OAuth 2.0 com https://www.googleapis.com/auth/spreadsheets.readonly e uma conta com acesso à planilha.',
    operations: [['planilha', 'Consultar metadados da planilha', '/spreadsheets/{spreadsheetId}', { fields: 'string' }],
      ['valores', 'Consultar valores de um intervalo', '/spreadsheets/{spreadsheetId}/values/{range}', { majorDimension: 'string' }]],
  },
  {
    slug: 'github-rest', name: 'GitHub REST API', baseUrl: 'https://api.github.com',
    category: 'Desenvolvimento', summary: 'Consulte issues, pulls e execuções dos workflows de um repositório.', authentication: 'bearer-token',
    docsUrl: 'https://docs.github.com/en/rest',
    setup: 'Crie um token de acesso refinado para a organização e o repositório, com leitura de Issues, Pull requests ou Actions conforme necessário. Salve-o no campo secreto Authorization com o prefixo Bearer.',
    operations: [['issues', 'Listar issues do repositório', '/repos/{owner}/{repo}/issues', { state: 'string', page: 'integer', per_page: 'integer' }],
      ['pulls', 'Listar pull requests', '/repos/{owner}/{repo}/pulls', { state: 'string', page: 'integer', per_page: 'integer' }],
      ['actions', 'Listar execuções de workflows', '/repos/{owner}/{repo}/actions/runs', { status: 'string', page: 'integer', per_page: 'integer' }]],
  },
];

// Keep these presets on the existing REST review/import path rather than installing endpoints on selection.
export function listOfficialRestPresets() {
  return presets.map(({ slug, name, category, summary, authentication, docsUrl, baseUrl, setup, operations }) => ({
    slug, name, category, summary, authentication, docsUrl, baseUrl, setup,
    operations: operations.map(([id, name, path, , body]) => ({ id, name, path, method: body ? 'POST' as const : 'GET' as const })),
  }));
}

export function previewOfficialRestPreset(slug: string) {
  const preset = presets.find((candidate) => candidate.slug === slug);
  if (!preset) return undefined;
  const paths = Object.fromEntries(preset.operations.map(([id, summary, path, query = {}, body]) => [path, { [body ? 'post' : 'get']: {
    operationId: `${slug}-${id}`, summary,
    parameters: [
      ...Array.from(path.matchAll(/\{([^}]+)\}/g), ([, name]) => ({ name, in: 'path', required: true, schema: { type: 'string' } })),
      ...Object.entries(query).map(([name, type]) => ({ name, in: 'query', schema: { type } })),
    ],
    ...(body ? { requestBody: { content: { 'application/json': { schema: body } } } } : {}),
    responses: { 200: { description: 'Resposta da API' } },
  } }]));
  const headerScheme = (name: string) => ({ type: 'apiKey', in: 'header', name });
  const customFields = preset.credentialFields ?? (preset.header ? [preset.header] : []);
  const schemes: Record<string, Record<string, string>> = customFields.length
    ? Object.fromEntries(customFields.map(name => [name, headerScheme(name)]))
    : { vendor: { type: 'http', scheme: preset.basic ? 'basic' : 'bearer' } };
  for (const name of preset.extraHeaders ?? []) schemes[name] = headerScheme(name);
  const preview = parseApiSpec(JSON.stringify({
    openapi: '3.0.3', info: { title: preset.name, version: '1.0.0', description: preset.setup },
    servers: preset.baseUrl ? [{ url: preset.baseUrl }] : [], paths,
    components: { securitySchemes: schemes },
    security: [Object.fromEntries(Object.keys(schemes).map(name => [name, []]))],
  }));
  return {
    ...preview,
    detectedFramework: 'Catálogo de APIs oficiais',
    serviceSuggestion: { ...preview.serviceSuggestion, slug: preset.slug, docsUrl: preset.docsUrl, sourceFormat: 'official-rest' },
    operations: preview.operations.map((operation) => ({ ...operation, description: operation.description === operation.name ? '' : operation.description })),
  };
}
