# OC — Conectores OAuth: conexão, documentação e segurança

> Proposta SDD aprovada com o merge do PR #51. **OC-01** (PR #52) e **OC-02** (PR #53) mergeadas. **OC-03** e **OC-04** implementadas, aguardando aceite. Todas as etapas da proposta foram implementadas.
> Fonte normativa: [SPEC.md](../SPEC.md) §9.2 e §16. Análise de segurança: [SEGURANCA-OAUTH-PREVIA](SEGURANCA-OAUTH-PREVIA.md).
> Origem: sessão de grilling de 2026-12-02 (decisões Q1–Q17 no §6).

## 1. Problema

Conectores configurados como OAuth falham na primeira conexão quando o provedor não aceita registro automático de cliente (nem CIMD nem DCR). O sistema responde "não aceita registro automático" e só mostra um passo a passo para cinco provedores fixos no código (Google, GitHub, Microsoft, Slack e Atlassian). Para os demais, o usuário fica sem orientação. Além disso, o template não tem onde guardar instruções de configuração, instruções de uso ou vídeo.

Causa raiz: para provedores em modo `manual`, a única saída hoje é o usuário criar o próprio app OAuth. O template já suporta um app cadastrado pelo admin (`oauthClientId`/`oauthClientSecret`), mas isso não foi adotado como caminho principal, e adotá-lo hoje teria um risco crítico (S1).

## 2. Objetivos

1. Conectar com um clique nos provedores populares, por meio de **conectores oficiais** definidos no código, com o app OAuth do Plugway configurado por variável de ambiente.
2. Todo conector com instruções de configuração, instruções de uso e, opcionalmente, vídeo.
3. Nenhum token ou segredo vaza: o app compartilhado só entra em produção depois de S1 e S2 corrigidos.
4. Fase 2: o conector não cai para `needs_auth` sem motivo real, e o usuário é avisado quando cai.

Fora de escopo: melhorias de desempenho de skills (PR separado, guiado pela medição) e rotação da `ENCRYPTION_KEY` (E13).

## 3. Requisitos

### Segurança (pré-requisito do app compartilhado)

- **RN-OC-001 — Issuer fixado com client estático.** Instalação que usa client estático (do template ou do próprio usuário) só conclui `auth()` se o `issuer` e o `token_endpoint` descobertos forem exatamente os valores fixados no template (ou fixados na instalação, para app do usuário), comparando origem e caminho. Divergência: aborta antes de enviar code, verifier ou secret, marca `needs_auth` com código `OAUTH_ISSUER_MISMATCH` e registra evento técnico sem segredo. Nova versão de template não herda `oauthClientId`/`oauthClientSecret` nem o issuer fixado: o admin precisa reaprovar.
- **RN-OC-002 — Egress do MCP remoto e do OAuth.** Transportes Streamable HTTP e SSE, a descoberta OAuth e `auth()` usam o `fetch` com IP fixado da política E1-01 (`pinnedHttpRequest`): resolve e autoriza todos os IPs a cada hop, conecta ao IP aprovado preservando Host e SNI, e aceita redirect só na mesma origem (no máximo 5), com deadline e limite de corpo. Nenhum header de `configSchema` (secret ou não) vai para outra origem. Endpoints OAuth descobertos (`authorization_endpoint`, `token_endpoint`, `registration_endpoint`) passam pela mesma política antes de qualquer requisição.
- **RN-OC-003 — Erros sanitizados.** Erros de MCP remoto e OAuth devolvidos ao agente e gravados em `lastError` usam código estável e mensagem fixa em pt-BR (por exemplo `UPSTREAM_UNAVAILABLE`, `NEEDS_AUTH`, `OAUTH_ISSUER_MISMATCH`, `OAUTH_CLIENT_REQUIRED`), mais o `trace_id`. O log técnico usa uma linha por falha. Erros HTTP do transporte são classificados pelo status, sem interpretar nem registrar o corpo. Nos demais detalhes, são removidos `Bearer …`, `access_token`, `refresh_token`, `id_token`, `code`, `code_verifier`, `client_secret` e valores `secret` conhecidos da instalação.
- **RN-OC-004 — Segredo do app compartilhado.** O Client ID e o Secret dos apps OAuth do Plugway vêm **só de variáveis de ambiente** (RN-OC-041) e nunca são gravados no banco, no repositório, em logs ou em mensagens, nem retornados por API, export ou ferramenta admin do MCP. Produção e stage usam apps distintos. O legado `Template.oauthClientSecret` (app anexado pelo admin a template da comunidade) continua funcionando e passa a ser gravado com `encryptBound` e AAD `["plugway:template-oauth-secret:v1", templateId]`, com leitura dupla do formato sem AAD e regravação.

### Documentação por conector

- **RN-OC-010 — Campos.** Template ganha `setupGuide` (markdown, até 20 000 caracteres), `usageGuide` (markdown, até 8 000) e `videoUrl` (opcional), todos versionados com o template e sujeitos à fila de aprovação existente. O autor do template escreve, o admin aprova.
- **RN-OC-011 — Vídeo.** `videoUrl` só aceita HTTPS de YouTube (renderizado como `youtube-nocookie.com/embed`), Vimeo (`player.vimeo.com`) ou Loom (`loom.com/embed`), normalizado para a URL de embed no servidor. Renderização em iframe com `sandbox="allow-scripts allow-same-origin allow-presentation"`, `referrerpolicy="no-referrer"` e `frame-src` do CSP restrito a esses domínios. Não há upload de vídeo.
- **RN-OC-012 — Renderização segura.** Markdown sem HTML cru, sanitizado, com links só `https:`/`mailto:` e `rel="noopener noreferrer"`. A URL de callback e a URL do Client ID Metadata Document são inseridas pelo sistema em marcadores (`{{callbackUrl}}`, `{{clientMetadataUrl}}`) e não digitadas pelo autor.
- **RN-OC-013 — Onde o guia aparece.** O `setupGuide` aparece na instalação quando o modo for `manual` sem client, quando `startOAuth` devolver `OAUTH_CLIENT_REQUIRED` e quando a instalação estiver em `needs_auth` ou `error`. Sem `setupGuide` no template, aparece o guia por provedor do código (`oauthProviderGuide`). Sem nenhum dos dois, aparece o texto genérico atual.
- **RN-OC-014 — Uso pelo agente.** `list_mcp_tools({ mcp })` passa a incluir `usage` com o `usageGuide`, até 4 000 caracteres, delimitado e acompanhado do aviso de que é conteúdo do autor do conector, não instrução do sistema. Não aparece na listagem sem `mcp` nem na busca por `query`, para não inchar o contexto inicial (objetivo 1 da SPEC). Instalação em `needs_auth` passa a trazer `reconnectUrl` na listagem.

### Conectores oficiais (definidos no código)

- **RN-OC-040 — Definição no código.** Cada conector oficial é um diretório `packages/core/connectors/<slug>/` com `connector.ts` (slug, nome, categoria, logo, transporte, URL, `issuer` e `tokenEndpoint` fixados, escopos padrão, `authorizationParams`, `videoUrl` opcional e nomes das variáveis de ambiente) e os markdown `setup.md` e `usage.md`. A mudança de qualquer item passa por PR. A revisão do PR substitui a fila de moderação.
- **RN-OC-041 — Credenciais por ambiente.** As credenciais do app OAuth de um oficial vêm de `PLUGWAY_OAUTH_<PROVEDOR>_CLIENT_ID` e `PLUGWAY_OAUTH_<PROVEDOR>_CLIENT_SECRET` (o secret é opcional quando o provedor aceita cliente público). Elas são lidas na execução e mantidas só em memória. Trocar o secret exige reiniciar `api` e `mcp`.
- **RN-OC-042 — Sincronização.** Na inicialização da API, os oficiais são sincronizados pelo slug, como já ocorre com `ensureBuiltinTemplates`: criados como `official=true`, `status=approved`, `visibility=public`, `authorId=null`. Falha na sincronização de um oficial não derruba a API: o erro é registrado e os demais seguem.
- **RN-OC-043 — Campo explícito.** O template ganha `official Boolean @default(false)`. O catálogo mostra o selo **Oficial** e ordena os oficiais primeiro. Nada deduz "oficial" a partir de `authorId` nulo.
- **RN-OC-044 — Somente leitura e slug reservado.** Templates oficiais não podem ser editados, versionados, rejeitados nem removidos pelo painel ou pelas ferramentas admin do MCP, nem pelo admin. Os slugs dos oficiais são reservados: template da comunidade com o mesmo slug é recusado na criação.
- **RN-OC-045 — Mudança de definição.** Alterar descrição, guias, logo, categoria ou `videoUrl` atualiza o template no lugar. Alterar URL, issuer, token endpoint, escopos padrão ou `authorizationParams` cria uma nova versão (`supersedesId`), e as instalações existentes recebem o aviso de nova versão já existente, sem migração silenciosa.
- **RN-OC-046 — Sem credencial no ambiente.** Oficial cujas variáveis de ambiente obrigatórias não estejam definidas fica oculto no catálogo daquele ambiente e não aceita instalação nova. Instalações existentes ficam em `needs_auth` com o código `OFFICIAL_APP_UNAVAILABLE`. O painel admin lista os oficiais sem credencial configurada, mostrando só os nomes das variáveis, nunca valores.
- **RN-OC-047 — Restrição na comunidade.** Não se cadastra app OAuth novo em template da comunidade. Os apps já anexados continuam funcionando até serem removidos. Na comunidade vale "use seu próprio app", guiado pelo `setupGuide`.

### App OAuth compartilhado

- **RN-OC-020 — Ordem do client.** A ordem do ADR-17 continua: app do usuário > app do template (no oficial, o das variáveis de ambiente) > CIMD/DCR. O app do Plugway só existe em conector oficial (RN-OC-047). O app do usuário continua disponível (por exemplo, para tenants corporativos).
- **RN-OC-021 — Parâmetros de autorização por provedor.** Mapa padrão no código por issuer (nos oficiais, declarado no `connector.ts`) (Google: `access_type=offline`, `prompt=consent`; Microsoft: escopo `offline_access`; Atlassian: `audience=api.atlassian.com` e `offline_access`), sobrescrito por `Template.authorizationParams` (JSON chave → string, lista de chaves permitidas, sem `client_id`, `redirect_uri`, `state`, `code_challenge*` nem `response_type`).
- **RN-OC-022 — Gmail na v1.** Conectores com escopos restritos do Google (Gmail) não recebem app compartilhado na v1. Usam "use seu próprio app" com `setupGuide`.

### Confiabilidade do token (fase 2)

Precedente no próprio código: os serviços REST com OAuth (RN-EVO-074) já usam trava single-flight, transporte com IP fixado e renovação proativa. OC-04 reaproveita esse desenho.

- **RN-OC-030 — Trava de refresh.** Renovar o token de uma instalação exige trava no Redis (`oauth:refresh:<installationId>`, TTL de 30 s). Depois de obter a trava, relê os tokens do banco e só renova se o token ainda for o que falhou. `invalidateCredentials('tokens')` só apaga o token por compare-and-swap (se o ciphertext atual for o mesmo que falhou).
- **RN-OC-031 — Classificação.** `invalid_grant`, `invalid_client` e `unauthorized_client` vindos do refresh marcam `needs_auth`, não `error`.
- **RN-OC-032 — Aviso.** Na transição para `needs_auth` por falha real de refresh, envia e-mail (Resend) ao dono, com no máximo 1 por instalação a cada 24 h, contendo o link de reconexão e nenhum dado de token.
- **RN-OC-033 — Refresh proativo.** Job renova tokens com `expiresAt` nos próximos 10 min, sob a trava do RN-OC-030. Falhas de conexão, timeout e HTTP 5xx na descoberta adiam novas tentativas agendadas por 15 min na instalação, tanto para renovar o token quanto para listar tools. A pausa não revoga o token nem impede atualização manual.
- **RN-OC-034 — Medição.** Registrar, sem payload, cada transição de status de instalação (de → para, código, timestamp) para medir quedas por instalação e provedor.

## 4. ADRs propostos

| # | Decisão | Motivo |
|---|---|---|
| ADR-OC-01 | App OAuth do Plugway só em **conectores oficiais definidos no código**, sempre com issuer fixado | Tira a fricção do usuário, e todo uso do secret passa por código revisado. A fixação evita que o MCP escolha para onde vai o secret (S1). |
| ADR-OC-02 | `fetch` com IP fixado (E1-01) também para MCP remoto e OAuth | Fecha a lacuna registrada em E1-01 "Limites" (S2). |
| ADR-OC-03 | Guias e vídeo como campos do template, moderados; vídeo só por embed de domínios permitidos | Reusa versionamento e moderação existentes. Upload exigiria armazenamento e moderação de mídia. |
| ADR-OC-04 | `usageGuide` só em `list_mcp_tools({ mcp })` | Preserva o contexto mínimo inicial (ADR-08). |
| ADR-OC-05 | Gmail sem app compartilhado na v1 | A verificação CASA tem custo e prazo sem demanda comprovada. |
| ADR-OC-06 | Trava Redis + CAS no refresh (fase 2) | Evita que a disputa entre os processos `api` e `mcp` apague o token válido. |
| ADR-OC-07 | Credenciais dos apps oficiais em variáveis de ambiente, não no banco | Separa produção de stage, tira o secret do banco, de backups e do export. O custo é que trocar o secret exige reiniciar. |
| ADR-OC-08 | Código como fonte da verdade dos oficiais: sincronização por slug, somente leitura no painel, slugs reservados e nova versão quando a mudança afeta o consentimento | A revisão do PR substitui a moderação. Mudanças de URL, issuer ou escopo exigem reconexão consciente. |
| ADR-OC-09 | Campo `official` explícito no template | `authorId` nulo também acontece quando o autor é removido (`onDelete: SetNull`). |

## 5. Etapas, dependências e aceite

| Etapa | Prioridade | Depende de | Entrega | Aceite |
|---|---|---|---|---|
| **OC-00** | P0 | — | `scripts/oauth-probe-report.mjs` + esta proposta + análise de segurança | Script roda no container da API sem gravar nada e gera a tabela real de modos. **Entregue neste PR.** |
| **OC-01** | P0 | OC-00 | RN-OC-001, 002, 003 | Fixture: MCP anuncia issuer diferente → zero requisições ao token endpoint falso e status `OAUTH_ISSUER_MISMATCH`. Redirect cross-origin com `X-API-Key` → zero hits no destino. DNS com rebinding simulado → bloqueado. `token_endpoint` interno → bloqueado. Sentinela de token ausente das respostas ao agente, do `lastError` e do `CallLog`. Regressões E0/E1 verdes. |
| **OC-02** | P1 | — (pode rodar em paralelo com OC-01) | RN-OC-010 a 014 (migration aditiva) | Migration vazia e populada. Markdown com `<script>`, `javascript:` e iframe → neutralizados. `videoUrl` fora da lista → rejeitado na API. Guia aparece nos três estados do RN-OC-013. `usage` presente só com `mcp`. |
| **OC-03** | P1 | **OC-01 aceito em produção**, OC-02 | RN-OC-004, 020 a 022 e 040 a 047; primeiro lote de oficiais conforme OC-00 | Migration aditiva (`official`, `authorizationParams`). Oficial sincroniza na inicialização e é idempotente. Mudança de escopo gera nova versão. Painel e ferramentas admin recusam editar oficial. Slug reservado recusado na comunidade. Oficial sem variável de ambiente fica oculto e aparece na lista do admin. Em stage, um oficial conecta com um clique. Sentinela do secret ausente de API, export, logs, banco e erros. Runbook de troca de secret testado em stage. |
| **OC-04** | P1 | OC-01 | RN-OC-030 a 034 (fase 2) | Duas renovações concorrentes → um refresh no provedor e token final válido. `invalid_grant` → `needs_auth` + 1 e-mail. Job proativo renova antes de expirar. |

Cada etapa = uma branch, um PR e aceite do dono antes da seguinte (SPEC §16, "Ciclo de entrega"). Bloqueio explícito: **nenhum app compartilhado em produção antes do aceite de OC-01**.

## 6. Decisões da sessão de grilling (2026-12-02)

| Q | Decisão |
|---|---|
| Q1 | Dor principal: conectores OAuth que não conectam e não dizem como configurar. |
| Q2 | Medição junto da correção principal da fase 2 (RN-OC-034). |
| Q3 | Trava no caminho do SDK agora (fase 2), job proativo depois. |
| Q4 | E-mail ao usuário quando o conector cair, no máximo 1 a cada 24 h. |
| Q5 | Parâmetros por provedor: padrão no código + sobrescrita no template. |
| Q6 | Melhorias de skills depois do OAuth, em PR próprio. |
| Q7 | App OAuth do Plugway no template como caminho principal. |
| Q8 | `setupGuide`, `usageGuide` e `videoUrl`, opcionais. |
| Q9 | O autor escreve, a fila de aprovação existente modera. |
| Q10 | Vídeo por embed com lista de domínios permitidos, sem upload. |
| Q11 | `usageGuide` ao agente só com `list_mcp_tools({ mcp })`, com limite. |
| Q12 | Guias do código como padrão por provedor, template sobrescreve. |
| Q13 | Confiabilidade do token em fase 2. |
| Q14 | S1 e S2 são pré-requisito do app compartilhado em produção. |
| Q15 | Script de probe sobre os templates reais (OC-00). |
| Q16 | Gmail com "use seu próprio app" na v1. |
| Q17 | Análise salva em `docs/SEGURANCA-OAUTH-PREVIA.md`. |
| — | Conectores que precisam de app do Plugway são registrados no código e apresentados como conector oficial. |
| Q18 | Client ID e Secret dos oficiais em variáveis de ambiente por ambiente (Coolify). |
| Q19 | Oficial sem credencial no ambiente fica oculto no catálogo, e o admin vê a lista dos pendentes. |
| Q20 | Campo `official` explícito, selo **Oficial**, oficiais primeiro no catálogo. |
| Q21 | Código é a fonte da verdade: sincronização por slug, somente leitura no painel, slugs reservados. |
| Q22 | Guias e descrição atualizam no lugar; URL, issuer e escopos geram nova versão. |
| Q23 | Guias dos oficiais em `packages/core/connectors/<slug>/` (`connector.ts`, `setup.md`, `usage.md`). |
| Q24 | Sem app OAuth novo em template da comunidade; os existentes continuam funcionando. |
| Q25 | Primeiro lote de oficiais definido pela saída do OC-00 (candidatos: GitHub, Slack, Microsoft, Google Calendar, Google Drive, Nuvemshop). |

## 7. Apps OAuth a criar (preliminar; confirmar com OC-00)

Callback de produção: `https://plugway.lecabe.com.br/api/oauth/upstream/callback`. Stage usa a própria `APP_URL`. Um app por ambiente.

| Provedor | Conectores | Precisa app? | Onde | Observações |
|---|---|---|---|---|
| Google | Calendar, Drive | Sim (alta confiança) | Google Cloud Console → OAuth client "Web application" | Escopos sensíveis exigem verificação do app. Gmail fica fora (Q16). |
| GitHub | GitHub | Sim (provável) | GitHub → Developer settings → OAuth App (ou GitHub App) | Exige secret. |
| Microsoft | Outlook direto | Sim | Entra ID → App registrations (multi-tenant) | `offline_access`, verificação do publisher, consentimento de admin em alguns tenants. |
| Slack | Slack | Sim | api.slack.com/apps | App com MCP habilitado; exige secret. |
| Nuvemshop | Nuvemshop, Nuvemshop Latam | Sim (provável) | Portal de Parceiros Nuvemshop | Conexão vinculada a uma loja. |
| Atlassian | Rovo | Provavelmente não (registro automático) | developer.atlassian.com/console, se cair em manual | — |
| Notion, Vercel, Canva, Context7, Hugging Face | — | Provavelmente não | — | Confirmar com OC-00. |

Cada provedor confirmado em modo `manual` vira um conector oficial (RN-OC-040), com as variáveis `PLUGWAY_OAUTH_<PROVEDOR>_CLIENT_ID` e `PLUGWAY_OAUTH_<PROVEDOR>_CLIENT_SECRET` no Coolify, uma vez para produção e outra para stage.

A coluna "Precisa app?" ainda não foi verificada na rede: este ambiente não alcança os hosts dos provedores. A fonte de verdade é a saída do script OC-00.

## 8. Divergências registradas

- SPEC §9.2 diz que o `state` expira em 10 min; o código usa 15 min (`STATE_TTL_MS`). Corrigir a SPEC ou o código em OC-01, com decisão do dono.
- SPEC §9.2 coloca "app do template" antes de DCR na sequência descritiva (itens 1–3) e a ordem por instalação (ADR-17) inclui CIMD, que não aparece na lista. Consolidar na atualização de §9.2 em OC-01.

## 9. OC-01 — notas de implementação, deploy e rollback

- **Código:** `packages/core/src/upstream-fetch.ts` (transporte fixado), `upstream-errors.ts` (erros públicos e redação), `upstream-oauth.ts` (pin e autenticação do client), `upstream.ts` (transportes, pin por origem do client, backfill), API (`installations.service.ts`, `admin.controller.ts`, `catalog.controller.ts`) e hub (`hub.ts`).
- **Migration:** `20261202020000_template_oauth_pin` (três colunas nulas em `Template`, aditiva).
- **Pin legado (decisão de implementação):** templates com app e sem pin são fixados na inicialização da API, pela descoberta atual, e a linha "pin fixado" vai para o log. Instalações com app do próprio usuário e sem pin aprendem o pin no primeiro refresh. Falhar fechado desconectaria todos os usuários atuais no deploy; aprender no primeiro uso mantém o serviço e protege dali em diante.
- **Depois do deploy:** conferir no log da API as linhas `[oauth] pin fixado para o template …` e confirmar que o issuer de cada template é o esperado. Se algum estiver errado, remover e cadastrar de novo o app no admin (o pin é refeito).
- **Salvar app OAuth no admin agora exige descoberta:** se o MCP não responder aos metadados, o app não é salvo e a mensagem traz o código do erro.
- **Rollback:** a migration é aditiva, e o código anterior ignora as colunas novas. Reverter o deploy não exige reverter o banco.
- **Pendente:** decidir a expiração do `state` (SPEC §9.2 diz 10 min; o código usa 15 min).

## 10. OC-02 — notas de implementação

- **Código:** `packages/core/src/connector-guides.ts` (normalização do vídeo, limites, `agentUsage`), API (`catalog.controller.ts`, `installations.service.ts`), hub (`hub.ts`), web (`components/markdown.tsx`, `components/connector-guides.tsx`, formulário de template, página da instalação, revisão no admin) e `deploy/Caddyfile` (CSP `frame-src`).
- **Sem dependência nova:** o markdown usa um renderizador próprio, seguro por construção (só elementos React). O preço é suportar só o subconjunto documentado no formulário.
- **Formato de erro do painel:** junto com a OC-02 entrou a correção do diagnóstico (códigos `UPSTREAM_UNAUTHORIZED`, `UPSTREAM_NOT_FOUND`, `UPSTREAM_UNREACHABLE` e `OAUTH_CLIENT_REQUIRED`), que a página da instalação usa para escolher o aviso.
- **Fora desta etapa:** a ferramenta admin do MCP que cria conectores no catálogo ainda não aceita os guias. Eles entram pelo painel.
- **Rollback:** migration aditiva; o código anterior ignora as colunas novas. O header CSP pode ser removido do Caddy sem efeito colateral.

## 11. OC-03 — resultado do OC-00 e decisões

Saída do probe em produção (2026-12-02): de ~150 conectores OAuth, 13 provedores exigem app próprio (`manual`): Google (23 conectores), GitHub (só como URL própria), Slack, Canva, Asana, HubSpot, Zoom, Box, Docusign, Wrike e Render. Nuvemshop, Atlassian e Outlook (Pipedream) aceitam registro automático e não precisam de app.

| Q | Decisão |
|---|---|
| Q26 | Primeiro lote: Google (Calendar, Docs, Sheets, Slides, Tasks, Contacts, Chat), GitHub e Slack; Canva em seguida (URL do MCP a confirmar). |
| Q27 | Google Cloud (13 conectores) fora do app oficial (`cloud-platform` é amplo demais). |
| Q28 | Drive e Gmail continuam com "use seu próprio app" (escopos restritos). |
| Q29 | GitHub oficial criado do zero; a instalação de URL própria continua até o usuário migrar. |
| Q30 | `state` OAuth de 15 min (SPEC §9.2 atualizada). |
| Q31 | Script de probe incluído na imagem da API. |

Desvios da proposta: os guias dos oficiais ficaram em TS (não em `.md`) para irem no `dist`; o pin dos oficiais usa o issuer do código e descobre os endpoints a partir dele, em vez de fixar também o token endpoint no código (só o do Google pôde ser conferido daqui).

## 12. OC-04 — notas de implementação

- A hipótese da análise foi confirmada no código do SDK 1.32 (`auth()` chama `invalidateCredentials('tokens')` em `invalid_grant`).
- A trava usa uma coluna do próprio `UpstreamOAuthToken` (o core não tem Redis). Ela vale entre `api` e `mcp` e entre réplicas.
- Medição pedida na Q2: `InstallationStatusEvent` por instalação, para contar quedas antes e depois do deploy, por exemplo `SELECT code, count(*) FROM "InstallationStatusEvent" WHERE "toStatus"='needs_auth' GROUP BY code`.
- Rollback: as migrations são aditivas. Para desligar só o aviso por e-mail, remova `RESEND_API_KEY` (o e-mail vira log).
