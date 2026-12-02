# Análise prévia de segurança — OAuth upstream e conectores

> Base para o [OC-CONECTORES-OAUTH](OC-CONECTORES-OAUTH.md). Data: 2026-12-02.
> Escopo: vazamento de tokens e segredos no fluxo OAuth upstream, transporte MCP remoto, armazenamento cifrado e as novidades propostas (app OAuth compartilhado no template, guias e vídeo por conector).
> Método: leitura do código no branch atual. **Não** houve teste de intrusão, execução em produção nem consulta à rede dos provedores. Hipóteses que dependem do comportamento do SDK `@modelcontextprotocol/sdk@^1.32` estão marcadas como tal.

## 1. O que já está correto (manter e cobrir com regressão)

| Controle | Onde |
|---|---|
| Tokens do hub (manual e OAuth) guardados só como SHA-256; rotação de refresh com compare-and-swap | `apps/mcp/src/oauth-provider.ts` |
| Tokens upstream, client registration, code verifier, config de instalação e `oauthClientSecret` do template cifrados (AES-256-GCM) | `packages/core/src/upstream-oauth.ts`, `crypto.ts`, `admin.controller.ts` |
| API nunca devolve segredo: `publicTemplate` remove o client, `maskConfig` mascara a config, painel recebe só `hasClientSecret` | `catalog.controller.ts`, `installations.service.ts` |
| Export de conta remove `oauthClientSecret` dos templates | `account.controller.ts` |
| `state` do callback: HMAC, 15 min, amarrado ao usuário, nonce de uso único; callback exige a sessão de quem iniciou | `upstream-oauth.ts`, `installations.service.ts#finishOAuth` |
| URL de instalação de template é imutável (client do template só é usado com a URL moderada) | `installations.service.ts` (update só altera `url` sem `templateId`) |
| `CallLog` sem payload; tickets de download de skill só com hash no Redis, 5 min | `apps/mcp/src/hub.ts` |
| DCR do hub restringe `redirect_uri` (https ou loopback; sem `javascript:`/`data:`) | `apps/mcp/src/oauth-provider.ts` |

## 2. Achados

### S1 — CRÍTICO (bloqueia app compartilhado): client secret enviado a authorization server escolhido pelo MCP

O SDK descobre o authorization server pelos metadados publicados pelo **próprio servidor MCP** (RFC 9728 → RFC 8414) e envia `client_id`/`client_secret` ao `token_endpoint` descoberto. Hoje o `client_secret` do template só é enviado ao endereço que a descoberta apontar.

Cenário: domínio do MCP comprometido, DNS sequestrado ou nova versão de template apontando outro `url`. O MCP anuncia um authorization server controlado pelo atacante e recebe o `client_secret` do app **compartilhado** do Plugway (Google, GitHub…), válido para todos os usuários. Também recebe o code e o code verifier do usuário.

Correção: quando houver client estático (template ou instalação), fixar `issuer` e `token_endpoint` esperados e recusar a autorização se a descoberta divergir (comparação exata de origem). Nova versão de template **não** herda o app sem nova aprovação explícita do admin.

### S2 — ALTO: transporte MCP remoto e `auth()` usam `fetch` global (sem pin de IP e sem controle de redirect)

`assertPublicUrl` valida só uma vez em `connectRemote` (`packages/core/src/upstream.ts`). Depois disso, `StreamableHTTPClientTransport`, `SSEClientTransport` e `auth()` do SDK (`installations.service.ts`) usam o `fetch` global:

- **DNS rebinding (SSRF):** o host resolve para IP público na validação e para IP interno na conexão.
- **Vazamento de headers estáticos em redirect:** o `fetch` remove `Authorization` em redirect cross-origin, mas **encaminha headers customizados** (ex.: `X-API-Key` definido em `configSchema` com `target: header`).
  - *Correção da análise (OC-01):* o SDK 1.32.2 já segue redirect só dentro da origem (`redirectPolicy: 'same-origin'`), então este item estava mitigado. Em compensação, o SDK mescla `requestInit.headers` também nas chamadas OAuth (descoberta, registro e token), que vão a **outro host**: os headers configurados na instalação iam para o authorization server. OC-01 corrige isso (headers só para a origem do MCP).
- **Metadados OAuth com endpoints internos:** `token_endpoint`/`registration_endpoint` apontando para `169.254.169.254` ou rede interna → requisição a partir do container da API/MCP.

A SPEC (E1-01, "Limites") já registra que o pinning e os redirects do SDK HTTP/SSE/OAuth não estão garantidos. Correção: reutilizar `pinnedHttpRequest`/`assertRedirectOrigin` (`packages/core/src/pinned-http.ts`) em um `fetch` próprio passado aos transportes (`fetch`) e a `auth({ fetchFn })`. Redirect só na mesma origem, deadline e limite de corpo.

### S3 — MÉDIO: ciphertexts sem AAD (sem vínculo ao registro)

`UpstreamOAuthToken.tokens/clientRegistration/codeVerifier`, `Installation.config` e `Template.oauthClientSecret` usam `encrypt`/`encryptJson` sem contexto. Stored values já usam `encryptBound` com AAD. Quem tiver escrita no banco (SQL injection, backup restaurado, operador) pode **transplantar** o ciphertext de uma linha para outra: a instalação do usuário A passa a operar com o token do usuário B, sem precisar da chave.

Correção: envelope com AAD `["plugway:upstream-token:v1", installationId]`, `["plugway:installation-config:v1", installationId]` e `["plugway:template-oauth-secret:v1", templateId]`, com leitura dupla (legado sem AAD → regrava com AAD) durante a migração.

### S4 — MÉDIO: chave única, sem identificação e reaproveitada

Uma só `ENCRYPTION_KEY`, sem `kid` no envelope, e reaproveitada como chave do HMAC do `state` (`${encryptionKey}:upstream-state`). Vazamento da chave não tem resposta sem perder os dados cifrados. Já previsto em **E13** (rotação dual-read). Neste ciclo: derivar chaves por finalidade (HKDF) para o `state` e documentar o runbook de troca do `client_secret` do app compartilhado. A rotação da chave mestra continua em E13.

### S5 — MÉDIO: erros brutos de upstream e do SDK chegam ao agente e ao banco

`hub.ts` devolve `Erro ao chamar "mcp/tool": ${msg}` e grava `lastError` (texto puro, exibido no painel). Mensagens do SDK podem incluir o corpo da resposta HTTP do provedor, inclusive respostas do token endpoint. RN-EVO-013 já impõe isso ao REST, mas não ao MCP remoto.

Correção: mensagem pública com código estável e texto fixo. Detalhe só no log técnico, correlacionado por `trace_id`, com redação de `Bearer …`, `access_token`, `refresh_token`, `id_token`, `code=`, `client_secret`, `code_verifier` e cabeçalhos `secret` conhecidos.

### S6 — MÉDIO (funcionalidade nova): guias markdown e vídeo

- **XSS no painel:** `setupGuide`/`usageGuide` renderizados sem HTML cru, com sanitização e links só `https:`/`mailto:` com `rel="noopener noreferrer"`. Vídeo apenas por iframe de domínios permitidos (YouTube nocookie, Vimeo, Loom), com `sandbox`, `referrerpolicy=no-referrer` e `frame-src` no CSP.
- **Prompt injection no agente:** `usageGuide` entregue em `list_mcp_tools({ mcp })` como dado delimitado e marcado como não confiável, com limite de tamanho, e sempre depois da moderação do template.
- **Phishing no guia:** o guia não pode pedir que o usuário cole segredos em outro lugar. A URL de callback é inserida pelo sistema, não digitada pelo autor.

### S7 — BAIXO

- `finishOAuth` com falha em `auth()` não limpa o code verifier nem grava `lastError` legível.
- `invalidateCredentials('all')` não zera `expiresAt` (o painel mostra validade de token inexistente).
- Corrida de refresh entre processos `api` e `mcp` (**hipótese**, depende do SDK chamar `invalidateCredentials('tokens')` em `invalid_grant`): disponibilidade, não vazamento. Fase 2 (trava Redis + compare-and-swap).

## 3. Requisitos de segurança do app OAuth compartilhado

1. Um app por ambiente (produção e stage separados). Stage nunca usa o client de produção.
2. Escopos mínimos por template. Escopo novo exige nova versão moderada.
3. O app compartilhado só existe em conector oficial definido no código. O `client_secret` vem de variável de ambiente, nunca é gravado no banco e nunca sai por API, export LGPD, ferramentas admin do MCP, logs ou mensagens de erro. O app legado anexado a template da comunidade fica cifrado com AAD do template.
4. Issuer e token endpoint fixados (S1).
5. Runbook de troca do secret sem desconectar usuários: o provedor aceita dois secrets durante a janela, e o refresh dos tokens existentes não depende do secret antigo após a troca.
6. Provedores com escopos restritos (Gmail): sem app compartilhado na v1. O conector usa "use seu próprio app", guiado pelo `setupGuide` (decisão Q16).

## 4. Fora do escopo desta análise

Runner stdio/nsjail, sessão web e CSRF do painel, Caddy/CSP atual, banco e backups no Coolify e o OAuth AS do hub em profundidade (apenas verificado por amostragem).

## 5. Achados durante a implementação de OC-01

- **SDK chama `addClientAuthentication` sem `this`:** o SDK repassa `provider.addClientAuthentication` solto. Como método de classe, quebraria toda troca de token com client estático. Implementado como propriedade ligada à instância, com teste do caminho feliz.
- **Header duplicado no SSE (bug que já existia):** o código antigo reinjetava os headers da instalação no `fetch` do EventSource, mas o SDK já os incluía. O GET inicial do SSE enviava `X-API-Key: K, K`, o que quebraria a autenticação por header em conectores SSE. Corrigido; o teste de integração cobre.
