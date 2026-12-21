import { parseApiSpec } from '@plugway/core';

type Operation = readonly [id: string, label: string, path: string, query?: Record<string, 'string' | 'integer' | 'boolean'>];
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
];

// Keep these presets on the existing REST review/import path rather than installing endpoints on selection.
export function listOfficialRestPresets() {
  return presets.map(({ slug, name, category, summary, authentication, docsUrl, baseUrl, setup, operations }) => ({
    slug, name, category, summary, authentication, docsUrl, baseUrl, setup,
    operations: operations.map(([id, name, path]) => ({ id, name, path, method: 'GET' as const })),
  }));
}

export function previewOfficialRestPreset(slug: string) {
  const preset = presets.find((candidate) => candidate.slug === slug);
  if (!preset) return undefined;
  const paths = Object.fromEntries(preset.operations.map(([id, summary, path, query = {}]) => [path, { get: {
    operationId: `${slug}-${id}`, summary,
    parameters: [
      ...Array.from(path.matchAll(/\{([^}]+)\}/g), ([, name]) => ({ name, in: 'path', required: true, schema: { type: 'string' } })),
      ...Object.entries(query).map(([name, type]) => ({ name, in: 'query', schema: { type } })),
    ],
    responses: { 200: { description: 'Resposta da API' } },
  } }]));
  const scheme = preset.header ? { type: 'apiKey', in: 'header', name: preset.header } : { type: 'http', scheme: 'bearer' };
  const preview = parseApiSpec(JSON.stringify({
    openapi: '3.0.3', info: { title: preset.name, version: '1.0.0', description: preset.setup },
    servers: preset.baseUrl ? [{ url: preset.baseUrl }] : [], paths,
    components: { securitySchemes: { vendor: scheme } }, security: [{ vendor: [] }],
  }));
  return {
    ...preview,
    detectedFramework: 'Catálogo de APIs oficiais',
    serviceSuggestion: { ...preview.serviceSuggestion, slug: preset.slug, docsUrl: preset.docsUrl, sourceFormat: 'official-rest' },
    operations: preview.operations.map((operation) => ({ ...operation, description: operation.description === operation.name ? '' : operation.description })),
  };
}
