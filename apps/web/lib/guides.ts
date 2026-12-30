/** Guias públicos do Plugway. O texto cita botões e abas pelo nome: ao mudar um deles na tela, mude aqui. */
export interface GuideStep {
  title: string;
  text: string;
  code?: string;
  tip?: string;
}

export interface Guide {
  slug: string;
  group: GuideGroup;
  /** Nome curto, para listas e para o índice. */
  short: string;
  title: string;
  lead: string;
  /** Sistema a que o guia se refere. */
  brand?: string;
  need?: string[];
  steps: GuideStep[];
  end?: string;
}

export const GUIDE_GROUPS = {
  start: { name: 'Começar', text: 'Da conta nova à primeira chamada.' },
  systems: { name: 'Sistemas brasileiros', text: 'O que copiar em cada um e onde colar.' },
  control: { name: 'Cuidar do acesso', text: 'Quem usa o quê, e várias lojas na mesma API.' },
} as const;
export type GuideGroup = keyof typeof GUIDE_GROUPS;

const ENDPOINT = 'https://plugway.lecabe.com.br/mcp';

const importModel = (name: string): GuideStep => ({
  title: `Importar o modelo ${name}`,
  text: `Abra Conectores, escolha Conectores de API e clique em Importar API. Em Modelo pronto, escolha ${name}. As consultas já vêm ligadas; deixe assim por enquanto.`,
});
const createInstance = (credentials: string): GuideStep => ({
  title: 'Criar a primeira instância',
  text: `Dê um nome que o time reconheça, como Loja Centro. ${credentials}`,
});
const RELEASE: GuideStep = {
  title: 'Ligar o que os agentes podem chamar',
  text: 'Na última etapa, ligue Ler e consultar. Deixe Criar e alterar desligado até precisar. Depois, clique em Escolher quem usa.',
};
const signIn = (name: string, portal: string): GuideStep[] => [
  {
    title: 'Copiar o endereço de retorno',
    text: `Na instância criada, clique em Credenciais, abra a aba Token e escolha OAuth com login. O Plugway mostra um endereço de retorno. Copie e registre no aplicativo, ${portal}, sem mudar nada.`,
  },
  {
    title: 'Preencher os dados do aplicativo',
    text: 'Na mesma tela, preencha Endereço de login e Endereço do token com os endereços de autorização e de token que estão na documentação para desenvolvedores do sistema. Cole também o Client ID e o Client Secret.',
    tip: 'Abra Ajustes do token e, em Como enviar as credenciais, escolha No cabeçalho (Basic). O sistema recusa as credenciais no corpo da chamada.',
  },
  {
    title: 'Autorizar a conta',
    text: `Clique em Salvar e entrar na conta. Abre a página do ${name}: entre com a conta da empresa certa e autorize.`,
    tip: 'Se você administra mais de uma empresa, confira o nome dela antes de autorizar.',
  },
];

export const GUIDES: readonly Guide[] = [
  {
    slug: 'primeira-chamada',
    group: 'start',
    short: 'Criar a conta e fazer a primeira chamada',
    title: 'Criar a conta e fazer a primeira chamada',
    lead: 'Do cadastro até ver o seu agente usando um dos seus sistemas.',
    need: ['Um e-mail que você consiga abrir agora', 'Um agente que aceite MCP, como Claude, Codex ou Cursor', 'O login de um sistema que você já usa, como GitHub ou Notion'],
    steps: [
      { title: 'Criar a conta', text: 'Informe nome, e-mail e uma senha com pelo menos 10 caracteres.' },
      { title: 'Confirmar o e-mail', text: 'Abra o e-mail do Plugway e clique no link. Ele vale 24 horas. Se não chegou, olhe a caixa de spam.' },
      { title: 'Conectar um sistema', text: 'Na Visão geral, o primeiro passo mostra sugestões do catálogo. Escolha uma e entre com a sua conta quando a página do sistema abrir. O Plugway não vê a sua senha.' },
      { title: 'Ligar o seu agente', text: 'No segundo passo, clique no seu agente e depois em Abrir. Se ele não abrir sozinho, adicione um servidor MCP com este endereço e autorize quando ele pedir.', code: ENDPOINT },
      { title: 'Pedir algo simples', text: 'Mande este pedido ao agente. Quando ele responder, os números aparecem na Visão geral.', code: 'Liste as ferramentas que você tem no Plugway e diga o que dá para fazer com cada uma.' },
    ],
    end: 'A Visão geral passa a mostrar as chamadas do seu agente.',
  },
  {
    slug: 'ligar-agente',
    group: 'start',
    short: 'Ligar o Claude, o Codex ou o Cursor',
    title: 'Ligar o Claude, o Codex ou o Cursor ao Plugway',
    lead: 'O endereço é o mesmo para todos. O que muda é onde você cola.',
    need: ['Uma conta no Plugway', 'O agente instalado, ou o Claude aberto no navegador'],
    steps: [
      { title: 'Claude no navegador', text: 'Nas configurações do Claude, abra Conectores e adicione um conector personalizado. Dê o nome Plugway e cole o endereço.', code: ENDPOINT },
      { title: 'Claude Code', text: 'Rode o comando no terminal. Depois, abra o Claude Code, digite /mcp e escolha Plugway para autorizar.', code: `claude mcp add --transport http --scope user plugway ${ENDPOINT}` },
      { title: 'Codex', text: 'Rode o comando no terminal e autorize no navegador quando ele abrir.', code: `codex mcp add plugway --url ${ENDPOINT}` },
      { title: 'Cursor', text: 'Na Visão geral do Plugway, clique em Cursor e depois em Abrir o Cursor. A instalação já vem preenchida. Confirme e autorize.' },
      { title: 'Autorizar', text: 'O Plugway mostra o que o agente vai poder usar. Escolha tudo ou só alguns conectores e clique em Autorizar.', tip: 'Você pode mudar essa escolha depois, em Conexões.' },
    ],
    end: 'O agente aparece em Conexões.',
  },
  {
    slug: 'chamada-falhou',
    group: 'start',
    short: 'Conferir por que uma chamada falhou',
    title: 'Conferir por que uma chamada falhou',
    lead: 'Onde olhar, do mais comum ao mais raro.',
    steps: [
      { title: 'Ver o que aconteceu', text: 'Abra Monitoramento, aba Chamadas, e escolha o resultado Com problema. Clique na chamada: o motivo aparece em uma frase, com o que fazer.' },
      { title: 'O conector requer autenticação', text: 'O login no sistema venceu. Em Conectores, clique em Autorizar e entre de novo. O que cada conexão pode usar continua como estava.' },
      { title: 'A ferramenta não está liberada', text: 'Em Conexões, abra a conexão do agente e clique no conector. Ligue a ferramenta que ele precisa.' },
      { title: 'O conector está instável', text: 'O sistema demorou ou não respondeu. Espere alguns minutos e peça de novo ao agente. Se continuar, confira o endereço na página do conector.' },
      { title: 'Pedir ajuda', text: 'Copie o código da chamada e envie junto com a sua mensagem. Ele não mostra o conteúdo.' },
    ],
  },
  {
    slug: 'omie',
    group: 'systems',
    brand: 'Omie',
    short: 'Omie',
    title: 'Conectar o Omie com App Key e App Secret',
    lead: 'Clientes, produtos e contas.',
    need: ['Acesso de administrador ao Omie da empresa', 'O aplicativo da empresa criado no Omie'],
    steps: [
      { title: 'Copiar a App Key e o App Secret', text: 'No Omie, abra o aplicativo da empresa e copie os dois valores. Cada empresa do Omie tem o seu par.' },
      importModel('Omie ERP'),
      createInstance('Cole a App Key e o App Secret nos campos indicados. O endereço já vem preenchido.'),
      RELEASE,
      { title: 'Repetir para as outras lojas', text: 'Se cada loja é uma empresa no Omie, crie outra instância com o par de chaves dela.', tip: 'No Omie, até as consultas usam POST. É normal e não altera nada.' },
    ],
    end: 'A instância aparece em Conectores de API.',
  },
  {
    slug: 'bling',
    group: 'systems',
    brand: 'Bling',
    short: 'Bling',
    title: 'Conectar o Bling com um aplicativo próprio',
    lead: 'Produtos, contatos e pedidos de venda.',
    need: ['Acesso de administrador ao Bling', 'Permissão para cadastrar aplicativos no Bling'],
    steps: [
      { title: 'Cadastrar o aplicativo', text: 'Na área de desenvolvedores do Bling, cadastre um aplicativo. Marque só as permissões de leitura do que vai usar e copie o Client ID e o Client Secret.' },
      importModel('Bling ERP'),
      createInstance('O endereço já vem preenchido, e o acesso é feito no passo seguinte.'),
      ...signIn('Bling', 'na página dele no Bling'),
      RELEASE,
    ],
  },
  {
    slug: 'conta-azul',
    group: 'systems',
    brand: 'Conta Azul',
    short: 'Conta Azul',
    title: 'Conectar a Conta Azul com uma aplicação própria',
    lead: 'Pessoas, vendas e contas.',
    need: ['Acesso de administrador à Conta Azul', 'Cadastro no Portal do Desenvolvedor da Conta Azul'],
    steps: [
      { title: 'Criar a aplicação', text: 'No Portal do Desenvolvedor, crie uma aplicação e copie o Client ID e o Client Secret. Guarde o Client Secret como uma senha.' },
      importModel('Conta Azul'),
      createInstance('O endereço já vem preenchido, e o acesso é feito no passo seguinte.'),
      ...signIn('Conta Azul', 'no Portal do Desenvolvedor').map((step) => ({ ...step, text: step.text.replace('página do Conta Azul', 'página da Conta Azul') })),
      RELEASE,
    ],
  },
  {
    slug: 'asaas',
    group: 'systems',
    brand: 'Asaas',
    short: 'Asaas',
    title: 'Conectar o Asaas com uma chave de API',
    lead: 'Cobranças e clientes.',
    need: ['Acesso de administrador ao Asaas'],
    steps: [
      { title: 'Gerar a chave', text: 'No painel do Asaas, gere uma chave de API com permissão de leitura e copie na hora.' },
      importModel('Asaas'),
      createInstance('Cole a chave no campo access_token.'),
      { title: 'Usar o sandbox, se for teste', text: 'O sandbox tem conta, chave e endereço próprios. Troque o endereço da instância por este.', code: 'https://api-sandbox.asaas.com/v3', tip: 'A chave de produção não funciona no sandbox, nem a do sandbox em produção.' },
      RELEASE,
    ],
  },
  {
    slug: 'focus-nfe',
    group: 'systems',
    brand: 'Focus NFe',
    short: 'Focus NFe',
    title: 'Conectar a Focus NFe com o token da empresa',
    lead: 'Consulta e emissão de notas fiscais.',
    need: ['Acesso ao painel da Focus NFe', 'A empresa emissora já cadastrada lá'],
    steps: [
      { title: 'Copiar o token', text: 'No painel da Focus NFe, abra a empresa e copie o token do ambiente que vai usar. Produção e homologação têm tokens diferentes.' },
      importModel('Focus NFe'),
      createInstance('O endereço já vem preenchido. O token entra no campo Authorization, como mostra o próximo passo.'),
      { title: 'Informar o token', text: 'A Focus NFe recebe o token no formato Basic. Rode este comando no terminal com o seu token e cole o resultado no campo Authorization da instância.', code: `printf 'Basic %s\\n' "$(printf '%s:' 'SEU_TOKEN' | base64)"`, tip: 'No Windows, use o Git Bash.' },
      { title: 'Usar a homologação, se for teste', text: 'Troque o endereço da instância por este e use o token de homologação.', code: 'https://homologacao.focusnfe.com.br/v2', tip: 'Nota emitida em produção vale de verdade, mesmo que tenha sido um teste.' },
      RELEASE,
    ],
  },
  {
    slug: 'nuvemshop',
    group: 'systems',
    brand: 'Nuvemshop',
    short: 'Nuvemshop',
    title: 'Conectar a Nuvemshop pelo login da loja',
    lead: 'Produtos, pedidos e clientes.',
    need: ['Acesso de administrador à loja'],
    steps: [
      { title: 'Adicionar o conector', text: 'Em Conectores MCP, procure por Nuvemshop no catálogo e clique em Instalar. Se ela não aparecer, clique em Adicionar conector e cole este endereço.', code: 'https://admin-mcp.nuvemshop.com.br/mcp' },
      { title: 'Autorizar a loja', text: 'Abre a página da Nuvemshop. Entre, escolha a loja e autorize. Não precisa copiar nenhuma chave.' },
      { title: 'Escolher as ferramentas', text: 'Em Conexões, abra a conexão do seu agente e clique na Nuvemshop. Deixe ligado só o que ele precisa.' },
    ],
    end: 'A loja aparece como conectada em Conectores MCP.',
  },
  {
    slug: 'vtex',
    group: 'systems',
    brand: 'VTEX',
    short: 'VTEX',
    title: 'Conectar a VTEX com uma chave de aplicação',
    lead: 'Consulta de pedidos.',
    need: ['Acesso de administrador ao Admin VTEX'],
    steps: [
      { title: 'Gerar a chave de aplicação', text: 'No Admin VTEX, crie uma chave de aplicação com um perfil só de leitura de pedidos. Copie o AppKey e o AppToken.' },
      importModel('VTEX Orders'),
      createInstance('No endereço, use o nome da sua conta VTEX. Depois, cole o AppKey e o AppToken nos campos indicados.'),
      RELEASE,
    ],
  },
  {
    slug: 'uma-api-varias-lojas',
    group: 'control',
    short: 'Usar a mesma API em várias lojas',
    title: 'Importar uma API e criar uma instância para cada loja',
    lead: 'Você importa uma vez. Cada loja tem o próprio endereço e as próprias credenciais.',
    need: ['As credenciais de cada loja no sistema'],
    steps: [
      { title: 'Importar a API', text: 'Em Conectores de API, clique em Importar API. Escolha um modelo pronto, cole o link da documentação ou envie o arquivo OpenAPI ou Postman.' },
      { title: 'Escolher os endpoints', text: 'Deixe ligadas só as consultas que vai usar. O que altera dados começa desligado.' },
      { title: 'Criar a primeira instância', text: 'Informe o nome da loja, o endereço e as credenciais. Se ela precisa de um dado a mais em toda chamada, adicione um cabeçalho. Ele também vai quando o Plugway busca o token.' },
      { title: 'Criar as outras', text: 'Clique em Outra instância e repita com os dados da loja. Os endpoints são os mesmos.' },
      { title: 'Comparar as lojas', text: 'Na página da API, cada linha é uma operação e cada coluna é uma loja. Ligue ou desligue por loja, ali mesmo.' },
    ],
    end: 'Cada loja pode ser liberada separadamente em Conexões.',
  },
  {
    slug: 'limitar-agente',
    group: 'control',
    short: 'Limitar o que um agente usa',
    title: 'Limitar o que cada agente pode usar',
    lead: 'Cada agente entra por uma conexão. É nela que você escolhe conector, ferramenta e endpoint.',
    steps: [
      { title: 'Abrir a conexão', text: 'Em Conexões, clique na conexão do agente. O painel mostra os conectores e as Skills que ele já usa.' },
      { title: 'Ligar ou desligar um conector', text: 'Use a chave ao lado do nome. A mudança vale na próxima chamada, sem precisar conectar o agente de novo.' },
      { title: 'Escolher ferramenta por ferramenta', text: 'Clique no nome do conector para ver a lista. Nas APIs, a lista mostra cada API e, dentro dela, cada endpoint.' },
      { title: 'Decidir sobre as novas', text: 'Quando um conector ganha ferramentas, elas entram sozinhas só se Liberar novas automaticamente estiver ligado.' },
      { title: 'Tirar o acesso', text: 'Revogar encerra a conexão na hora. Não dá para desfazer: para voltar, o agente precisa autorizar de novo.' },
    ],
  },
];

export const findGuide = (slug: string) => GUIDES.find((guide) => guide.slug === slug);
export const nextGuide = (current: Guide) => {
  const siblings = GUIDES.filter((guide) => guide.group === current.group);
  return siblings[siblings.indexOf(current) + 1];
};
