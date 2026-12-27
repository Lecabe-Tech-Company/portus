# Apps OAuth dos conectores oficiais: variáveis no Coolify

Este guia explica **quais variáveis de ambiente** colocar no Coolify para ligar os conectores oficiais do Plugway (OC-03) e **como obter cada valor**, provedor por provedor.

> **Nunca** cole Client ID ou Client Secret em chat, issue, PR ou documento. Os valores entram **só** no Coolify.

---

## 1. Resumo

| Variável | Provedor | Liga os conectores |
|---|---|---|
| `PLUGWAY_OAUTH_GOOGLE_CLIENT_ID` | Google | Google Calendar, Docs, Sheets, Slides, Tasks, Contacts e Chat |
| `PLUGWAY_OAUTH_GOOGLE_CLIENT_SECRET` | Google | (mesmos acima) |
| `PLUGWAY_OAUTH_GITHUB_CLIENT_ID` | GitHub | GitHub |
| `PLUGWAY_OAUTH_GITHUB_CLIENT_SECRET` | GitHub | GitHub |
| `PLUGWAY_OAUTH_SLACK_CLIENT_ID` | Slack | Slack |
| `PLUGWAY_OAUTH_SLACK_CLIENT_SECRET` | Slack | Slack |

**Regras gerais**

- As duas variáveis de um provedor (ID **e** Secret) precisam estar preenchidas. Com só uma delas, o conector continua oculto.
- Variável vazia ou ausente = conector **oculto** no catálogo daquele ambiente. Nada quebra. Os usuários continuam vendo a versão da comunidade ("use seu próprio app"), se existir.
- Os serviços `plugway-api` e `plugway-mcp` leem as variáveis (o `docker-compose.yml` já repassa as seis aos dois).
- **Produção e stage usam apps diferentes.** Cada app aceita só a URL de callback do próprio ambiente.
- **URL de callback** (é a mesma para todos os provedores):
  - Produção: `https://plugway.lecabe.com.br/api/oauth/upstream/callback`
  - Stage: `https://<domínio-de-stage>/api/oauth/upstream/callback` (o `APP_URL` de stage + `/api/oauth/upstream/callback`)

Você pode configurar um provedor por vez. Comece pelo que já tem usuários (Google Calendar, GitHub e Slack têm instalações hoje).

---

## 2. Onde colocar no Coolify

1. Abra o Coolify → projeto **Plugway** → aplicação **plugway** (a do Docker Compose).
2. Vá em **Environment Variables**.
3. Para cada variável, clique em **+ Add** (ou use o modo **Developer view** para colar várias linhas no formato `NOME=valor`).
4. Em cada variável:
   - **Nome:** exatamente como na tabela (maiúsculas, com `_`).
   - **Valor:** o valor copiado do provedor, sem aspas e sem espaços no começo ou no fim.
   - **Is Build Variable?** → **desligado**. O valor é lido quando o container roda, não no build.
   - Se houver a opção **Is Literal?**, ligue para o Secret (evita que `$` no valor seja interpretado).
5. Clique em **Save**.
6. Clique em **Redeploy** (ou **Restart**) da aplicação. A API sincroniza os conectores oficiais na inicialização.

### Como conferir se funcionou

1. Entre no Plugway como admin (com MFA ativo) → **Admin** → aba **Conectores oficiais**.
2. Para cada conector do provedor configurado, os três selos devem ficar verdes:
   - **Credenciais ok:** as duas variáveis chegaram ao container.
   - **Issuer fixado:** a API buscou os metadados OAuth direto do provedor (`accounts.google.com`, `github.com` ou `mcp.slack.com`) e fixou os endpoints.
   - **No catálogo:** o conector aparece em **Conectores**, com o selo **Oficial**.
3. Se aparecer **Sem credenciais**, confira o nome das variáveis e se o redeploy terminou. O quadro amarelo no topo lista as variáveis que faltam.
4. Se aparecer **Issuer não fixado**, veja o log do serviço `api` (linhas `[upstream] metadados do issuer oficial …`): normalmente é falha de rede de saída do container. Um novo redeploy tenta de novo.
5. Teste de ponta a ponta: instale o conector pelo catálogo, clique em **Autorizar**, conclua o login no provedor e confira se as ferramentas aparecem.

---

## 3. Google (Calendar, Docs, Sheets, Slides, Tasks, Contacts e Chat)

Um único app OAuth cobre os sete conectores.

### 3.1 Criar o projeto

1. Acesse https://console.cloud.google.com/ com a conta Google da Lecabe que vai ser dona do app.
2. No seletor de projetos (topo da tela) → **Novo projeto**.
   - Nome: `Plugway` (para stage, crie outro projeto: `Plugway Stage`).
   - Organização: a da Lecabe, se houver.
3. Clique em **Criar** e selecione o projeto novo no seletor.

### 3.2 Habilitar as APIs

Os servidores MCP do Google são serviços do Google Cloud e precisam estar habilitados **no projeto do Plugway**.

**Pelo console:** menu ☰ → **APIs e serviços** → **Biblioteca** → pesquise e clique em **Ativar** em cada uma:

- Google Calendar API
- Google Docs API
- Google Sheets API
- Google Slides API
- Google Tasks API
- People API (Contacts)
- Google Chat API
- E as APIs MCP correspondentes, se aparecerem na Biblioteca com "MCP" no nome (ex.: "Calendar MCP API").

**Ou pelo Cloud Shell** (ícone `>_` no topo do console), com o projeto selecionado:

```bash
gcloud services enable calendar-json.googleapis.com docs.googleapis.com sheets.googleapis.com slides.googleapis.com tasks.googleapis.com people.googleapis.com chat.googleapis.com
```

```bash
gcloud services enable calendarmcp.googleapis.com docsmcp.googleapis.com sheetsmcp.googleapis.com slidesmcp.googleapis.com tasksmcp.googleapis.com chatmcp.googleapis.com
```

> O segundo comando usa os nomes dos hosts MCP como nomes de serviço. Não consegui confirmar esses nomes daqui. Se o `gcloud` responder que algum não existe, procure o equivalente na Biblioteca do console. Se uma chamada do conector falhar depois com "API não habilitada", a mensagem do Google traz o link exato para ativar.

**Google Chat:** a Chat API exige configurar o app de Chat mesmo para chamadas em nome do usuário. Em **APIs e serviços** → **Google Chat API** → aba **Configuração**, preencha nome (`Plugway`), URL do avatar e descrição e salve. Pode deixar desmarcadas as funcionalidades interativas.

### 3.3 Tela de consentimento (Google Auth Platform)

Menu ☰ → **APIs e serviços** → **Tela de permissão OAuth** (no console novo aparece como **Google Auth Platform**).

1. **Branding**
   - Nome do app: `Plugway`
   - E-mail de suporte: um e-mail da Lecabe
   - Logo: o logo do Plugway (opcional, mas exigido na verificação)
   - Página inicial: `https://plugway.lecabe.com.br`
   - Política de privacidade e Termos de serviço: URLs públicas no domínio `lecabe.com.br` (exigidas na verificação)
   - Domínios autorizados: `lecabe.com.br`
   - Contato do desenvolvedor: e-mail da Lecabe
2. **Público-alvo (Audience):** **Externo**.
3. **Acesso a dados (Data access)** → **Adicionar ou remover escopos** → cole estes escopos (são exatamente os que o Plugway pede):

   ```text
   https://www.googleapis.com/auth/calendar
   https://www.googleapis.com/auth/documents
   https://www.googleapis.com/auth/spreadsheets
   https://www.googleapis.com/auth/presentations
   https://www.googleapis.com/auth/drive.file
   https://www.googleapis.com/auth/tasks
   https://www.googleapis.com/auth/contacts.readonly
   https://www.googleapis.com/auth/directory.readonly
   https://www.googleapis.com/auth/chat.spaces.readonly
   https://www.googleapis.com/auth/chat.memberships.readonly
   https://www.googleapis.com/auth/chat.messages
   ```

   Nenhum deles é **restrito** (Gmail e Drive completo ficaram de fora de propósito), mas vários são **sensíveis**, o que exige verificação (item 3.5).
4. **Usuários de teste:** enquanto o app estiver em "Teste", adicione aqui o e-mail de cada pessoa que vai usar (limite de 100).

### 3.4 Criar o client e copiar os valores

1. Menu ☰ → **APIs e serviços** → **Credenciais** (ou **Google Auth Platform** → **Clientes**) → **+ Criar credenciais** → **ID do cliente OAuth**.
2. Tipo de aplicativo: **Aplicativo da Web**.
3. Nome: `Plugway produção` (ou `Plugway stage`).
4. **Origens JavaScript autorizadas:** deixe vazio.
5. **URIs de redirecionamento autorizados** → **+ Adicionar URI** → cole a URL de callback do ambiente:
   `https://plugway.lecabe.com.br/api/oauth/upstream/callback`
6. Clique em **Criar**.
7. Na janela que abrir:
   - **ID do cliente** (termina em `.apps.googleusercontent.com`) → valor de `PLUGWAY_OAUTH_GOOGLE_CLIENT_ID`
   - **Chave secreta do cliente** (começa com `GOCSPX-`) → valor de `PLUGWAY_OAUTH_GOOGLE_CLIENT_SECRET`
   - Clique em **Baixar JSON** e guarde o arquivo em um cofre de senhas. No console novo, o secret só aparece inteiro nessa hora.
8. Cadastre as duas variáveis no Coolify (seção 2) e faça o redeploy.

### 3.5 Modo de teste x produção (importante)

- **Em "Teste":** só os usuários de teste conseguem autorizar, e **o Google expira o refresh token em 7 dias**. Cada usuário precisa reautorizar toda semana. Serve para validar com a equipe.
- **Para abrir para todos:** **Google Auth Platform** → **Público-alvo** → **Publicar app**. Como há escopos sensíveis, o Google pede a **verificação do app**:
  - domínio `lecabe.com.br` verificado no Google Search Console, com a mesma conta;
  - política de privacidade publicada, explicando o uso dos dados do Google;
  - vídeo (YouTube, pode ser não listado) mostrando o fluxo: instalar o conector, clicar em Autorizar, a tela de consentimento com o client ID visível e o uso de cada escopo;
  - justificativa de cada escopo.
- A verificação costuma levar de alguns dias a algumas semanas. Até lá, o Google mostra o aviso "app não verificado", e o guia do conector já avisa o usuário disso.

---

## 4. GitHub

### 4.1 Criar o OAuth App

Prefira criar na **organização** (o app fica da empresa, não de uma pessoa).

1. Acesse https://github.com/organizations/Lecabe-Tech-Company/settings/applications (ou: perfil da organização → **Settings** → **Developer settings** → **OAuth Apps**).
2. Clique em **New OAuth App** (ou **Register an application**).
3. Preencha:
   - **Application name:** `Plugway` (para stage: `Plugway Stage`)
   - **Homepage URL:** `https://plugway.lecabe.com.br`
   - **Application description:** opcional
   - **Authorization callback URL:** `https://plugway.lecabe.com.br/api/oauth/upstream/callback`
   - **Enable Device Flow:** desmarcado
4. Clique em **Register application**.

### 4.2 Copiar os valores

1. Na página do app, o **Client ID** aparece no topo → valor de `PLUGWAY_OAUTH_GITHUB_CLIENT_ID`.
2. Em **Client secrets** → **Generate a new client secret** (o GitHub pode pedir sua senha ou 2FA).
3. Copie o secret **na hora**, porque ele não aparece de novo → valor de `PLUGWAY_OAUTH_GITHUB_CLIENT_SECRET`.
4. Cadastre as duas variáveis no Coolify (seção 2) e faça o redeploy.

### 4.3 Observações

- O OAuth App aceita **uma** callback URL. Por isso stage precisa de um app próprio.
- O Plugway pede os escopos `repo read:org read:user`. Na tela de autorização, o usuário pode clicar em **Grant** ao lado de cada organização.
- Organizações com "restrição de apps de terceiros" precisam que um owner aprove o app do Plugway em **Settings** → **Third-party access**.

---

## 5. Slack

### 5.1 Criar o app

1. Acesse https://api.slack.com/apps → **Create New App** → **From scratch**.
2. **App Name:** `Plugway`. **Workspace:** o workspace da Lecabe (é só onde o app "mora"; com a distribuição pública ele pode ser instalado em outros).
3. Clique em **Create App**.

### 5.2 Callback e permissões

1. Menu lateral → **OAuth & Permissions**.
2. Em **Redirect URLs** → **Add New Redirect URL** → cole `https://plugway.lecabe.com.br/api/oauth/upstream/callback` → **Add** → **Save URLs**.
3. Em **Scopes** → **User Token Scopes**: adicione os escopos que a documentação do **servidor MCP do Slack** indicar (o Plugway pede ao Slack os escopos que o servidor MCP anuncia). Os de leitura e busca costumam ser `search:read`, `channels:history`, `groups:history`, `im:history`, `mpim:history`, `channels:read`, `users:read`, e `chat:write` para enviar mensagens.
4. Se o painel do app tiver uma seção de **MCP** ou **Agents & AI Apps**, habilite o acesso MCP. O conector do catálogo indica que o Slack exige app com MCP habilitado. Não consegui confirmar daqui o nome exato da opção nem se depende de aprovação do Slack.

### 5.3 Distribuição pública

Para pessoas de **outros** workspaces usarem:

1. Menu lateral → **Manage Distribution**.
2. Confira a lista **Share Your App with Other Workspaces** (callback HTTPS, sem informações fixas no código).
3. Clique em **Activate Public Distribution**.

### 5.4 Copiar os valores

1. Menu lateral → **Basic Information** → **App Credentials**.
2. **Client ID** → valor de `PLUGWAY_OAUTH_SLACK_CLIENT_ID`.
3. **Client Secret** → **Show** → copie → valor de `PLUGWAY_OAUTH_SLACK_CLIENT_SECRET`.
4. Cadastre as duas variáveis no Coolify (seção 2) e faça o redeploy.

### 5.5 Observações

- Workspaces com aprovação de apps ligada exigem que um admin do Slack aprove o Plugway.

---

## 6. Trocar um secret sem derrubar os usuários

1. No provedor, crie um **novo** secret, **sem apagar o antigo**. Google e GitHub permitem dois secrets ativos ao mesmo tempo; no Slack, use **Regenerate** só quando for trocar de vez.
2. Atualize `PLUGWAY_OAUTH_<PROVEDOR>_CLIENT_SECRET` no Coolify e faça o redeploy.
3. Teste uma autorização nova e uma chamada de um conector já conectado.
4. Apague o secret antigo no provedor.

Os tokens dos usuários não dependem do secret antigo: o próximo refresh já usa o novo.

---

## 7. Checklist final

- [ ] Google: projeto criado, APIs habilitadas, tela de consentimento com os escopos da seção 3.3, client "Aplicativo da Web" com a callback, variáveis no Coolify, usuários de teste cadastrados (ou app publicado e verificado)
- [ ] GitHub: OAuth App na organização, callback, Client ID e secret no Coolify
- [ ] Slack: app criado, callback, User Token Scopes, distribuição pública, Client ID e Secret no Coolify
- [ ] Redeploy feito
- [ ] **Admin** → **Conectores oficiais**: tudo verde
- [ ] Teste de ponta a ponta: instalar, autorizar e listar ferramentas
- [ ] Repetir com apps e valores **separados** no ambiente de stage
