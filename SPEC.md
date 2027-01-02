# SPEC — Plugway

> **Produto:** Plugway (`https://plugway.lecabe.com.br`) — SaaS público que agrega servidores MCP de cada usuário e os expõe a agentes por um único endpoint MCP com seis ferramentas fixas para integrações, skills e plugins.
> **Versão:** 0.1.0 · **Data:** 2026-11-27 · **Estado:** rascunho para revisão do dono
> **Modelo de desenvolvimento:** Spec Driven Development — este documento é a fonte da verdade.
> Divergência entre código e SPEC: **o código está errado**, ou a SPEC é atualizada primeiro (com registro em §14).
> **Referência visual e de stack:** `Workspace/TimeTracking` (mesma estrutura, outra paleta).

---

## Sumário

1. [Visão e objetivos](#1-visão-e-objetivos)
2. [Escopo da v1 e fora de escopo](#2-escopo-da-v1-e-fora-de-escopo)
3. [Glossário](#3-glossário)
4. [Atores e permissões](#4-atores-e-permissões)
5. [Modelo de domínio](#5-modelo-de-domínio)
6. [Casos de uso (CU)](#6-casos-de-uso-cu)
7. [Regras de negócio (RN)](#7-regras-de-negócio-rn)
8. [Interface MCP do hub](#8-interface-mcp-do-hub)
9. [Execução de MCPs e segurança](#9-execução-de-mcps-e-segurança)
10. [Stack e arquitetura](#10-stack-e-arquitetura)
11. [Design e UX](#11-design-e-ux)
12. [Requisitos não funcionais](#12-requisitos-não-funcionais)
13. [Plano de entrega (fases)](#13-plano-de-entrega-fases)
14. [Registro de decisões (ADR)](#14-registro-de-decisões-adr)
15. [Perguntas em aberto](#15-perguntas-em-aberto)
16. [Processo SDD e evolução](#16-processo-sdd-e-evolução)

---

## 1. Visão e objetivos

Agentes (Claude, Cursor, etc.) sofrem com contexto inflado quando dezenas de MCPs são conectados direto: cada tool de cada servidor entra no prompt.

O Plugway resolve isso. O usuário instala seus MCPs **uma vez** no hub e conecta o agente a **um único endpoint** (`https://plugway.lecabe.com.br/mcp`) que oferece seis operações estáveis.

- `list_mcp_tools` — descoberta progressiva dos MCPs e tools liberados;
- `call_mcp_tool` — executa uma tool de um MCP liberado.
- `search_skills` — busca por nome ou intenção no catálogo publicado para a credencial.
- `read_skill` — lê as instruções da revisão. Com `listFiles: true`, lista os caminhos, os tamanhos e os hashes dos arquivos da distribuição. Com `file`, lê um arquivo por caminho em blocos de texto ou de bytes em base64.
- `prepare_skill_download` — emite um link de cinco minutos para o ZIP autorizado ou, com `file`, para um arquivo individual.
- `import_plugin` — descobre plugins nativos liberados e prepara o download do ZIP completo e a instalação local no Codex ou Claude Code.

Objetivos:

1. Manter seis operações no contexto inicial, independentemente do tamanho dos catálogos.
2. Escopo fino: cada credencial de acesso (token ou grant OAuth) libera apenas as instalações e skills escolhidas.
3. Suportar MCPs stdio (`npx`, `uvx`, GitHub), Streamable HTTP e SSE.
4. Catálogo compartilhado de templates pré-configurados, moderado.
5. Segurança de SaaS multi-tenant hostil: código de um usuário nunca alcança dados de outro.

---

## 2. Escopo da v1 e fora de escopo

### Na v1

- Registro com email + senha, confirmação por email (Resend), MFA TOTP.
- Instalações de MCP: stdio (de template aprovado), Streamable HTTP, SSE.
- Autenticação upstream: headers estáticos e OAuth upstream.
- Catálogo de templates com fila de aprovação por admin (público ou privado).
- Credenciais de acesso: tokens manuais e grants OAuth 2.1 (DCR + PKCE), com escopo explícito por instalação e skill.
- Endpoint MCP do hub com descoberta e execução de ferramentas, busca e leitura de skills e preparação de download.
- Log de auditoria de chamadas (só metadados, 30 dias).
- Painel admin: moderação de templates e usuários.
- Exclusão e exportação de conta (LGPD).
- UI em pt-BR.

### Fora da v1

- Cobrança, planos e pagamento.
- Escopo por tool individual (o modelo já prevê, a UI não expõe).
- Repasse de resources, prompts e sampling dos MCPs de destino.
- Runtimes além de Node e Python/uv (sem Docker, sem binários arbitrários).
- Etapa de build customizada para repos GitHub.
- Login social e passkeys.
- i18n além de pt-BR (textos já centralizados).

---

## 3. Glossário

| Termo | Definição |
|-------|-----------|
| **Template** | Item do catálogo: transport, comando ou URL, versão fixada e schema dos campos de config. Nunca contém valores de segredo. |
| **Instalação** | Template (ou URL remota) + valores de config/segredos de um usuário. Tem slug único por usuário (ex. `github-pessoal`). |
| **Credencial de acesso** (`AccessGrant`) | Token manual ou grant OAuth que um agente usa para falar com `/mcp`. Libera um conjunto de instalações e skills. |
| **Runner** | Serviço que executa processos stdio em sandbox. |
| **Upstream** | O MCP de destino que o hub chama em nome do usuário. |
| **Cache de tools** | Resultado de `tools/list` de uma instalação, guardado no banco. |
| **Company** | Organização dona de MCPs, skills, APIs e chaves de agente. Cada conta tem exatamente uma, criada junto com a conta. |
| **Dono da company** | A conta (`User`) a que a company pertence (`Company.ownerId`). Usa tudo da company e é o único que renomeia a company. |
| **Admin da company** | Papel dentro de uma company, sem relação com o `Admin` da plataforma (§4). Entra com a entrega de pessoas. |

---

## 4. Atores e permissões

| Ator | Pode |
|------|------|
| **Visitante** | Registrar-se, ver o catálogo público. |
| **Usuário** | Gerenciar suas instalações, credenciais, logs; submeter templates; excluir/exportar a conta. |
| **Admin** | Tudo do usuário + aprovar/rejeitar templates, suspender usuários, cadastrar clients OAuth upstream. MFA obrigatório. |
| **Agente** | Chamar `/mcp` com uma credencial válida; só vê instalações do escopo dela. |
| **Dono da company** | Tudo que o usuário já fazia com os recursos da própria conta, agora como recursos da company; ver o nome e renomear a company. |
| **Admin da company** | Previsto para a entrega de pessoas: convidar, remover membros, gerir teams e cadastrar, editar e apagar recursos da company. Não renomeia a company, não promove nem rebaixa admins e não transfere a propriedade. O Admin da plataforma não herda este papel. |
| **Membro da company** | Previsto: usa só o que os teams dele liberam. Nenhuma ação de gestão. |

---

## 5. Modelo de domínio

```
User 1──* Installation *──0..1 Template
User 1──* AccessGrant *──* Installation   (via AccessGrantInstallation)
User 1──* Template (autor)
Installation 1──1 ToolCache
Installation 1──0..1 UpstreamOAuthToken
AccessGrant 1──* CallLog
User 1──1 Company   (ownerId único; criada junto com a conta)
Company 1──* Installation, RestService, RestEndpoint, RestApiDefinition, SkillPackage, StoredValue, AccessGrant
Company 1··* AuditLog   (id da company sem chave estrangeira: a auditoria sobrevive à exclusão)
```

### Entidades

**User**
`id`, `email` (único), `emailVerifiedAt`, `passwordHash` (argon2id), `role` (`user`|`admin`), `mfaSecret` (cifrado), `mfaEnabledAt`, `recoveryCodes` (hashes), `suspendedAt`, `createdAt`.

**Template**
`id`, `authorId`, `name`, `slug`, `description`, `transport` (`stdio`|`http`|`sse`|`builtin`), `runtime` (`node`|`python`|null), `command`, `args[]`, `packageRef` (versão exata: `pkg@1.4.2` ou `github:owner/repo#<sha>`), `url` (remotos), `configSchema` (JSON: campos, tipo, obrigatório, `secret: bool`, destino `env`|`header`|`arg`), `upstreamAuth` (`none`|`headers`|`oauth`), `oauthClientId`/`oauthClientSecret` (cifrado, opcional, cadastro do admin), `visibility` (`public`|`private`), `status` (`pending`|`approved`|`rejected`), `reviewedBy`, `reviewNote`, `supersedesId` (versão anterior), `createdAt`.

**Installation**
`id`, `userId`, `templateId` (null para remota livre), `slug` (único por usuário), `name`, `transport`, `url`, `config` (JSON cifrado AES-256-GCM; para `builtin` aceita `endpointIds` opcional para restringir endpoints), `status` (`ok`|`error`|`needs_auth`|`disabled`), `lastError`, `createdAt`.

**RestEndpoint**
`id`, `userId`, `slug` (único por usuário), `name`, `description`, `method` (`GET`|`POST`|`PUT`|`PATCH`|`DELETE`), `url` (suporta placeholders `{param}` no path), `headers` (JSON cifrado AES-256-GCM: `[{ name, value, secret }]`), `urlParams` (JSON: mapeamento de parâmetros `path` e `query` com `name`, `sourceKey`, `type`, `required`, `defaultValue`, `description`), `inputSchema` (JSON Schema validado antes da requisição), `outputSchema` (JSON Schema exposto como contrato na descoberta), `timeoutMs`, `enabled`, `createdAt`, `updatedAt`.

**Company**
`id`, `ownerId` (único, FK para `User`, exclusão em cascata), `name` (1 a 80 caracteres, nome inicial "Company de <nome da conta>"), `permissionVersion` (inteiro, começa em 1; reservado para invalidar permissões), `createdAt`, `updatedAt`.

**AuditLog**
`id`, `companyId` (sem chave estrangeira: excluir a company não apaga a auditoria), `actorId` (nulo se a conta do autor foi excluída), `action`, `targetType`, `targetId`, `outcome` (`allowed`|`denied`), `createdAt`. Nenhum campo livre: a lista de campos é fixa para não guardar credenciais.

**Companhia dos recursos.** `Installation`, `RestService`, `RestEndpoint`, `RestApiDefinition`, `SkillPackage`, `StoredValue` e `AccessGrant` ganham `companyId` (FK para `Company`, exclusão em cascata, aceita vazio no banco para a versão anterior continuar gravando). Um gatilho preenche o valor com a company do `userId` quando a gravação não informa. `Skill` herda do `SkillPackage`.

**ToolCache**
`installationId`, `tools` (JSON: nome, descrição, `inputSchema`), `refreshedAt`.

**UpstreamOAuthToken**
`installationId`, `accessToken`, `refreshToken` (cifrados), `expiresAt`, `clientRegistration` (DCR, cifrado).

**AccessGrant**
`id`, `userId`, `type` (`token`|`oauth`), `name`, `tokenPrefix` (`plw_xxxx`, para exibição), `tokenHash` (SHA-256), `oauthClientId`, `lastUsedAt`, `expiresAt`, `revokedAt`, `createdAt`.

**AccessGrantInstallation**
`grantId`, `installationId`, `allowedTools` (JSON, `null` = todas as tools, inclusive futuras; array de nomes = apenas as tools listadas), `allowedEndpoints` (JSON, `null` = todos os endpoints REST da instalação; array de `RestEndpoint.id` = apenas os endpoints listados para instalações `builtin`).

**AccountTokenTotal**
`userId` (PK/FK, exclusão em cascata), `inputTokens`, `outputTokens` (BigInt). Acumulador por conta, sem payload e independente da retenção de logs.

**CallLog**
`id`, `grantId`, `installationId`, `tool`, `status` (`ok`|`tool_error`|`timeout`|`denied`|`upstream_error`), `durationMs`, `requestBytes`, `responseBytes`, `createdAt`. Sem payload.

---

## 6. Casos de uso (CU)

- **CU-01 Registrar conta.** Email + senha → email de confirmação via Resend → link de uso único (24h). Login só após confirmar.
- **CU-02 Login.** Email + senha → se MFA ativo, código TOTP ou recovery code. Sessão em cookie httpOnly.
- **CU-03 Ativar MFA.** QR TOTP → confirmar código → exibir 10 recovery codes uma vez.
- **CU-04 Instalar do catálogo.** Escolher template aprovado → preencher o formulário gerado do `configSchema` → definir slug → hub conecta, roda `tools/list`, grava cache → `status=ok`. Se `upstreamAuth=oauth`, a instalação começa em `needs_auth` e aguarda autorização antes da primeira atualização.
- **CU-05 Instalar MCP remoto livre.** Informar URL (HTTP/SSE) + headers opcionais ou OAuth → mesmo fluxo de conexão e cache. Não passa por moderação.
- **CU-06 Submeter template stdio.** Informar runtime, comando, `packageRef` com versão exata, `configSchema`, visibilidade → `status=pending`. Para Node, o Plugway acrescenta `npx -y <pacote>`; um `-y` ou `--yes` inicial nos argumentos fixos é redundante e não vai para o MCP. Ao submeter uma instalação existente, o sistema pergunta se o usuário permite compartilhar no catálogo público.
- **CU-07 Moderar template (admin).** Ver comando, pacote, versão, autor → aprovar ou rejeitar com nota. Aprovado `private` fica visível só para o autor.
- **CU-08 Nova versão de template.** Nova submissão com `supersedesId` → após aprovação, instalações do template antigo mostram "nova versão disponível"; o usuário migra manualmente.
- **CU-09 Atualizar cache de tools.** Botão "Atualizar ferramentas", notificação `tools/list_changed` ou varredura a cada 5 min. Falha ao iniciar stdio, recusa HTTP 401/403, falha de conexão, timeout ou HTTP 5xx adiam novas tentativas agendadas por 15 min; o botão continua disponível. HTTP 401/403 não atualiza o cache e encerra a conexão rejeitada. OAuth sem registro automático e sem app configurado fica em `needs_auth`, fora da varredura.
- **CU-10 Criar token.** Nome, validade opcional, instalações liberadas → token `plw_...` exibido uma vez.
- **CU-11 Conectar agente via OAuth.** Cliente MCP faz DCR + PKCE no hub → usuário loga (com MFA) → tela de consentimento lista instalações para marcar → cria `AccessGrant type=oauth`.
- **CU-12 Gerenciar credenciais.** Lista única de tokens e grants OAuth: editar escopo, revogar, ver último uso.
- **CU-13 Ver logs.** Lista filtrável de `CallLog` por credencial, instalação, status, período.
- **CU-14 Excluir conta.** Confirmação por senha + MFA → encerra processos, apaga instalações, segredos, grants, a company e o histórico de chamadas; templates públicos aprovados ficam anonimizados. A auditoria de gestão da company (RN-COMP-06) não é apagada: fica com a ação, o alvo e o id da company, sem o autor.
- **CU-15 Exportar dados.** JSON com perfil, instalações (sem segredos), credenciais (sem hash), templates, logs e total acumulado de tokens.
- **CU-16 Consultar tokens acumulados.** Usuário abre Visão geral → vê total de entrada + saída, sem filtro temporal e com indicação da limitação histórica → link para `/tokens`. Conta nova mostra zero; falha de consulta oferece nova tentativa.
- **CU-17 Ver e renomear a company.** Usuário abre Company → vê o nome, o papel dele e o que pode fazer → o dono altera o nome e salva; qualquer outra pessoa vê o nome sem campo de edição.

---

## 7. Regras de negócio (RN)

- **RN-01** Só templates `approved` podem ser instalados. Stdio só existe via template aprovado (público ou privado).
- **RN-02** Todo template stdio fixa versão exata. `latest`, ranges e refs de branch são rejeitados na submissão.
- **RN-03** Template nunca guarda valores de campos `secret`. Compartilhar publica só a estrutura.
- **RN-04** Slug de instalação: `^[a-z0-9-]{2,40}, único por usuário.
- **RN-05** Token: 32 bytes aleatórios, prefixo `plw_`, guardado só como SHA-256. Exibido uma vez.
- **RN-06** Credencial só alcança instalações do próprio dono e do seu escopo. Fora disso: erro `denied`, logado. Vale para a chave do dono da company; chaves usadas como membro, com escopo próprio, entram com a entrega de teams (§16, PERM-01).
- **RN-07** Excluir uma instalação remove-a de todos os escopos.
- **RN-08** Segredos e tokens upstream: AES-256-GCM, chave mestra em `ENCRYPTION_KEY` (env). Nunca retornados pela API após gravados.
- **RN-09** Admin sem MFA ativo não acessa o painel admin.
- **RN-10** Sem quotas na v1: instalações, credenciais, chamadas e processos stdio por usuário são ilimitados. Continuam valendo os limites de segurança: rate limit de login (RN-13), limites de CPU/RAM/PIDs/tempo por processo e idle-kill (§9.1).
- **RN-11** Log de chamadas: só metadados, retenção 30 dias.
- **RN-12** Usuário suspenso: credenciais param de funcionar e processos são encerrados.
- **RN-13** Login: rate limit por IP e por email; bloqueio progressivo após falhas.
- **RN-14** O dashboard exibe o total acumulado de tokens de entrada + saída das chamadas registradas (descoberta e execução), incluindo erros, de todos os MCPs e credenciais da conta autenticada. O acumulador começa com os logs ainda disponíveis na migração; registros já eliminados não podem ser recuperados. Para contagens nulas, usar `ceil(bytes / 4)` por direção. A limpeza de logs de 30 dias não reduz o acumulado. O agregado integra a exportação e é excluído com a conta. Não representa cobrança de modelos.
- **RN-COMP-01** Toda conta tem exatamente uma company. O banco garante com `Company.ownerId` único. Uma segunda company para a mesma conta é rejeitada pelo banco e pela API (409). Ao fim de cada transação, toda conta tem a sua company: apagá-la ou passá-la a outra conta é recusado no commit, salvo quando a própria conta é excluída.
- **RN-COMP-02** A company de uma conta nova nasce na mesma transação da conta, por gatilho no banco. Se a company falha, a conta não é criada. O gatilho cobre qualquer caminho de criação, inclusive a versão anterior do Plugway.
- **RN-COMP-03** MCPs, skills, APIs REST (serviços, endpoints e definições), valores guardados e chaves de agente pertencem sempre a uma company. Na migração, os recursos existentes passam para a company da conta. Uma gravação da versão anterior sem `companyId` recebe a company do dono. O banco recusa um recurso cujo `companyId` não seja o da company do seu dono, ao gravar, ao mudar dono ou company e ao mudar o dono da company: a chave estrangeira composta de cada tabela de recursos exige o par dono e company da própria Company.
- **RN-COMP-04** `canUse` e `canManage` (`packages/core`) são os únicos pontos de decisão. O dono usa tudo. Qualquer caso não coberto, entrada inválida ou exceção resulta em negação. `canManage` recebe a ação e o papel: dono e admin podem convidar, remover membros, gerir teams e liberações e cadastrar, editar e apagar recursos; só o dono promove, rebaixa, remove admin, transfere a propriedade e renomeia a company.
- **RN-COMP-05** A recusa por falta de acesso é a mesma para recurso inexistente e para recurso de outra company. O servidor decide; a tela só desenha o que a resposta da API permite.
- **RN-COMP-06** Cada ação de gestão e cada negação gera um registro em `AuditLog` com quem, ação, alvo, company, resultado e quando. A lista de campos é fixa e o registro nunca guarda credenciais. O registro guarda o id da company sem chave estrangeira, então excluir a company não o apaga. Nesta entrega o registro existe quando há uma company de contexto: as decisões de `PATCH` e `POST /api/company` de uma conta com company (renomear, recusa por papel, segunda company recusada). Pedidos sem sessão, entrada inválida e contas sem company são recusados antes de haver company e não geram registro; a entrega de pessoas estende a auditoria a quem não pertence à company.
- **RN-COMP-07** A migração só acrescenta tabelas e colunas. Nenhuma coluna existente muda e as linhas antigas ficam idênticas. Voltar para a versão anterior do aplicativo funciona sobre o banco migrado; as tabelas e colunas novas ficam sem uso.
- **RN-COMP-08** Cada usuário tem uma única company nesta fase: não há seletor de company nem company pausada.

---

## 8. Interface MCP do hub

Endpoint: `POST https://plugway.lecabe.com.br/mcp` — Streamable HTTP.

Autenticação (qualquer uma):

- `Authorization: Bearer plw_...` (token manual);
- OAuth 2.1 com o hub como authorization server: metadata em `/.well-known/oauth-authorization-server` e `/.well-known/oauth-protected-resource`, DCR, PKCE obrigatório.

O agente encontra a skill pelo nome ou intenção com `search_skills`. Usa os mesmos `skillId` e `revisionId` nas chamadas seguintes. A leitura inicial de `read_skill` identifica referências e variantes. Para explorar a distribuição, o agente envia `listFiles: true` e percorre as páginas com `nextOffset`. Para ler uma entrada, envia `file` com o caminho listado. Quando o conteúdo vem em blocos, continua a partir do `nextOffset` retornado. Um agente com acesso HTTP também pode usar `prepare_skill_download` com o mesmo caminho para baixar o arquivo inteiro e conferir seu SHA-256. Se houver variantes diferentes, use o SHA-256 da distribuição escolhida. O Plugway verifica o acesso às skills que compartilham a distribuição em cada operação. [Plano de skills v1](docs/PLANO-SKILLS-V1.md).

A chamada `read_skill` com `reference` devolve o caminho canônico em `structuredContent.reference`, o texto em `structuredContent.content` e o tamanho UTF-8 em `structuredContent.byteLength`. Clientes que leem o bloco textual encontram esses mesmos campos no JSON de `content[0].text`. Um arquivo vazio tem tamanho zero. Uma referência ausente retorna `isError: true`, com a mensagem em `structuredContent.error` e no bloco textual.

### `import_plugin`

Na tela **Skills e plugins**, selecione **Plugins completos** e cole a URL pública de um repositório ou pasta no GitHub. A importação reconhece `.codex-plugin/plugin.json` e `.claude-plugin/plugin.json`, inclusive em pastas internas. Um manifesto na raiz da origem seleciona o plugin daquela raiz. Se houver vários plugins em pastas diferentes, cada um pode ser publicado e liberado individualmente. **Atualizar da origem** consulta o repositório e abre a revisão resultante no painel.

O agente chama `import_plugin({ query, client })` para descobrir plugins liberados. Depois, envia `{ pluginId, revisionId, client }` para obter a URL temporária, o SHA-256, o tamanho do ZIP e os argumentos da instalação. O agente verifica e extrai o ZIP em seu workspace. No Codex, registra um marketplace local e instala o pacote. No Claude Code, abre uma sessão com `--plugin-dir`. O processo local preserva os arquivos do manifesto, comandos, agentes, hooks, scripts e demais recursos que fazem parte da pasta original.

### `list_mcp_tools`

| Entrada | Saída |
|---------|-------|
| `{}` | Lista de instalações do escopo: `slug`, `name`, `status`, e para cada tool `name` + descrição curta (1ª frase, ≤160 chars). |
| `{ mcp }` | Tools daquela instalação com descrição completa e `inputSchema`. |
| `{ mcp, tool }` | Só aquela tool, completa. |

Lê do `ToolCache`, nunca sobe processo.

### `call_mcp_tool`

Entrada: `{ mcp: string, tool: string, arguments?: object }`.

- Valida escopo (RN-06) e existência da tool no cache.
- Repassa `tools/call` ao upstream; devolve `content` e `isError` do destino sem alteração.
- Timeout 60s → `isError: true` com mensagem clara.
- Gera `CallLog`.

---

## 9. Execução de MCPs e segurança

### Transports

- **stdio**: executado no serviço `runner` (§9.1).
- **Streamable HTTP / SSE**: o serviço `mcp` conecta direto ao upstream com o client do MCP SDK, injetando headers ou o token OAuth upstream.

### 9.1 Runner e sandbox

- Imagem com Node 24 (`npx`) e Python + `uv` (`uvx`).
- Cada instalação stdio = **um processo persistente**, iniciado na primeira chamada, compartilhado entre as credenciais do mesmo usuário, encerrado após **10 min ocioso**; reinício com backoff se cair.
- Cada processo roda em **nsjail**: `/tmp` efêmero e uma pasta `/work` persistente, só dela, sem acesso às pastas de outras instalações, limites de CPU/RAM/PIDs/tempo, usuário sem privilégio, só os env vars daquela instalação.
- Rede: internet permitida; bloqueados RFC1918, loopback, link-local (`169.254.0.0/16`, inclui metadata `169.254.169.254`) e a rede interna do compose.
- Cada instalação ganha um uid e um gid próprios na faixa `20000–29999`.
- **RN-SBX-03 — Rede própria:** cada processo tem namespace de rede próprio e sai para a internet por um `pasta` só dele, que roda com o gid da instalação, sem portas publicadas e sem atalho para o loopback do contêiner. `iptables` e `ip6tables` aplicam as mesmas rejeições por uid e por gid, exceto para o DNS do Docker (`127.0.0.11`). Um destino só é liberado depois de passar por todas as redes negadas, e cada uma deixa sua marca no tráfego; o resto da saída do contêiner é negado, menos a do próprio runner. Por isso, perder uma ou mais dessas regras pode deixar os pacotes ativos sem saída, mas não abre a rede interna. A garantia não cobre quem controla o contêiner e troca a política inteira. `RUNNER_DENY_EXTRA` bloqueia CIDRs extras, como o IP público do host, até 23 em IPv4 e 26 em IPv6; acima disso, o runner recusa pacotes. O comando do pacote só começa com a rede pronta, em até cerca de quatro segundos, e só então recebe a configuração da instalação. Se o `pasta` não inicia ou termina, o nsjail encerra o processo. Se o nsjail é morto, o kernel encerra o `pasta`, e o `init: true` do compose recolhe os processos órfãos.
- **RN-SBX-04 — IPv6:** o processo não recebe endereço nem rota IPv6 fora do próprio loopback até haver teste de saída em um host com IPv6. Antes de o `pasta` criar a interface, o runner desliga o IPv6 nela, só no namespace de rede do processo. O comando do pacote só começa depois de o processo ler, na própria interface, que o IPv6 está desligado. Qualquer outro resultado recusa o pacote, inclusive em um kernel iniciado sem IPv6, que não oferece essa leitura. O tráfego IPv4 não muda. Um conector que dependa de um endereço exclusivamente IPv6 não funciona. As regras de `ip6tables` continuam obrigatórias.
- **RN-SBX-05 — Privilégios do contêiner:** o runner descarta todas as capabilities e recebe de volta só as que têm justificativa em [DEPLOY.md](DEPLOY.md#privilégios-do-runner). A retirada de cada uma precisa quebrar uma função conhecida; se não quebrar, ela sai da lista.
- **RN-SBX-06 — Filtro de operações:** um filtro seccomp nega ao processo montagem, novos namespaces, depuração e leitura de memória de outros processos, módulos e programas do kernel, chaves do kernel, `io_uring` e sockets fora de uso comum (`AF_PACKET`, `AF_ALG`, `AF_VSOCK`). Vale também para a numeração x32; outras arquiteturas são encerradas. Pacotes que criam o próprio sandbox, como navegadores, precisam rodar sem ele.
- Limites por processo via cgroup v2 (o entrypoint delega `/sys/fs/cgroup/jails`): memória 512 MiB sem swap, 128 PIDs e 500 ms de CPU/s. O Compose passa `RUNNER_JAIL_MEM_MB`, `RUNNER_JAIL_PIDS` e `RUNNER_JAIL_CPU_MS` ao runner; os valores devem ser inteiros positivos aceitos pelo nsjail e pelo kernel. Teto do container: `mem_limit`/`cpus`/`pids_limit` no compose.
- **RN-SBX-01 — Recusa segura:** em `NODE_ENV=production`, o runner exige uma sonda inicial do nsjail bem-sucedida, com até quatro tentativas em intervalos crescentes e o motivo de cada falha no log, e verifica o firewall IPv4/IPv6, por uid e por gid, e a delegação dos limites antes de iniciar pacotes. Antes de cada envio de ferramenta ou página de descoberta, confirma novamente a proteção e os limites efetivos de memória, swap, PIDs e CPU do processo. Vale mesmo para instalações e conexões existentes. A recusa retorna `RUNNER_SANDBOX_UNAVAILABLE` no RPC e uma mensagem em pt-BR no painel e no MCP. O custo é O(r + p) para ler as regras do firewall e a lista de PIDs do cgroup do processo, sem percorrer outras instalações.
- **RN-SBX-02 — Saúde separada da execução:** `/health` do runner responde HTTP 200 enquanto o processo atende, mesmo sem poder executar pacotes. Após uma sonda inicial bem-sucedida, `sandbox.ok` guarda o estado geral do firewall, da delegação dos limites e da validade da configuração. O runner confere esse estado a cada cinco segundos e antes de atender chamadas de pacote. Os limites efetivos do processo só são conferidos antes do envio ao conector. Uma falha nessa conferência para um processo ativo também torna `sandbox.ok` falso até a próxima confirmação da proteção geral. Consultar a saúde não dispara verificações. Se a proteção geral está ativa, uma conexão já fechada ou em encerramento retorna erro do conector sem marcar o sandbox como indisponível. `/mcp/health` repassa o estado do sandbox separado da saúde do serviço; `/api/health` e `/mcp/health` continuam indicando falhas nas próprias dependências. Nenhuma das três respostas inclui texto interno de erro. O site e as operações que não precisam do sandbox não dependem de `sandbox.ok`.
- Os UIDs reservados para a sonda e o autoteste ficam fora da faixa de instalações de clientes e também são filtrados pelo firewall.
- Teste de escape: `node dist/selftest.js` no runner (ver DEPLOY.md). Mantém duas instalações ativas ao mesmo tempo e tenta alcançar arquivos, processos, sinais, memória, sockets abstratos e portas de uma a partir da outra, com um controle positivo para cada recurso. Também testa a rede interna, o filtro de operações, os limites pelo valor e pelo contador do cgroup da instalação e um MCP em Node e outro em Python. Um alvo de rede que nem o runner alcança sai como `SKIP`: ele não foi verificado. Os alvos de `SELFTEST_REQUIRE` reprovam nesse caso. Ele não abre portas no runner nem retira proteções; controles que fazem isso só rodam em uma cópia descartável.
- Pendência: o contêiner do runner ainda usa três exceções. `seccomp=unconfined` é requisito medido no Docker local (§15): com o perfil padrão do Docker, o nsjail não troca a raiz do processo. `apparmor=unconfined` e `systempaths=unconfined` são hipóteses a conferir no servidor (§15), assim como a regra de dispositivo do `/dev/net/tun`.
- Cache de pacotes (`npm`, `uv`): fica em `/work`, com escrita permitida e sem compartilhamento entre instalações. A versão do pacote é fixada no template.
- `mcp` ↔ `runner`: HTTP interno com segredo compartilhado; `runner` não tem acesso a Postgres.

### 9.2 OAuth upstream

1. Descoberta via metadata do upstream.
2. Tenta Dynamic Client Registration.
3. Sem DCR: usa `client_id`/`secret` cadastrados pelo admin no template.
4. Redireciona o usuário; callback em `/api/oauth/upstream/callback`; tokens cifrados; refresh automático. Falha de refresh → `status=needs_auth`.

Ordem de escolha do client OAuth, por instalação:

1. **App do próprio usuário**: client ID/secret informados na instalação (secret cifrado com `ENCRYPTION_KEY`, nunca devolvido pela API). Para provedores sem DCR em que o admin não cadastrou app.
2. **App do template**: cadastrado pelo admin em Admin → Templates → App OAuth.
3. **DCR**: registro dinâmico no authorization server do upstream, guardado por instalação.

Controles: PKCE S256 sempre; `state` aleatório de uso único, amarrado à sessão e com expiração de 15 min (Q30: o consentimento do Google com MFA pode passar de 10 min); `redirect_uri` fixo; `resource` (RFC 8707) enviado quando o upstream anuncia; escopos padrão do template, sobrescrevíveis por instalação. A UI mostra a URL de callback para o usuário cadastrar no provedor.

### 9.3 Outros controles

- Senhas argon2id; sessão em cookie `httpOnly`, `Secure`, `SameSite=Lax`; CSRF token nas mutações.
- Headers de segurança e CSP no Caddy/Next.
- Requisições a URLs remotas fornecidas pelo usuário também bloqueiam IPs internos (anti-SSRF), validado após resolução DNS.

---

## 10. Stack e arquitetura

Mesma stack do Time Tracking:

- **web**: Next.js 15 (standalone) + Tailwind 4 + Radix + lucide-react.
- **api**: NestJS 11 + Prisma 6 + PostgreSQL + Redis (ioredis: rate limit e cache). Jobs periódicos (limpeza de logs, sessões, pedidos OAuth expirados) com `@nestjs/schedule` no próprio processo da api, sem BullMQ.
- **mcp**: Express + `@modelcontextprotocol/sdk` (server para o agente, client para os upstreams).
- **runner**: Node + nsjail.
- Email: Resend.

### Deploy no Coolify

Três resources:

1. **App** — Docker Compose deste repo.
2. **PostgreSQL** — resource gerenciado.
3. **Redis** — resource gerenciado.

```
                 https://plugway.lecabe.com.br
                        │
                 ┌──────▼──────┐
                 │ gateway     │ Caddy :80  (único serviço com domínio)
                 └─┬────┬────┬─┘
          /        │    │/api│ /mcp, /.well-known/*
           ┌───────▼───┐ ┌▼───────────┐ ┌▼───────────┐
           │plugway-web│ │plugway-api │ │plugway-mcp │──HTTP interno──▶ plugway-runner
           │ :3000     │ │ :3001      │ │ :3002      │                  (nsjail)
           └───────────┘ └────┬───────┘ └────┬───────┘
                              └─ Postgres, Redis ─┘
```

- Monorepo npm workspaces: `apps/web`, `apps/api`, `apps/mcp`, `apps/runner`, `packages/shared` (tipos, schemas zod).
- Um `Dockerfile` multi-stage na raiz com um `target` por serviço (`web`, `api`, `mcp`, `runner`, `gateway`); o `docker-compose.yml` builda cada serviço a partir dele.
- api usa `globalPrefix('api')`; mcp escuta em `/mcp`; nenhum rewrite de path no gateway.
- Migrations: `prisma migrate deploy` no start da api.
- `runner` é o único serviço com privilégios extras: `cap_drop: [ALL]`, a lista mínima de RN-SBX-05, o dispositivo `/dev/net/tun` para a rede de cada processo e os três perfis `unconfined` de §9.1. nsjail e `pasta` são compilados do fonte em versões fixadas.

### Variáveis de ambiente principais

`DATABASE_URL`, `REDIS_URL`, `APP_URL`, `JWT_SECRET`/`SESSION_SECRET`, `ENCRYPTION_KEY`, `RESEND_API_KEY`, `RUNNER_SHARED_SECRET`.

---

## 11. Design e UX

- Mesma estrutura do Time Tracking (`TimeTracking/design-system/timetracking/MASTER.md`): layout, sidebar, componentes, densidade.
- Muda a paleta: primária violeta/índigo `#6D5EF5`, neutros frios; light e dark.
- Regra do dono: ui-ux-pro-max + app Lecio como referência; usabilidade primeiro.
- Telas: Login/Registro/MFA · Instalações · Catálogo · Credenciais (tokens + OAuth) · Logs · Configurações da conta · Admin (moderação, usuários) · Consentimento OAuth.
- Cada credencial mostra snippet de configuração pronto (Claude Code, Claude Desktop, Cursor, VS Code, Codex, genérico).
- Referência de produto: mcpmarket.com/hub. Espelhado: landing escura com hero de terminal e seções por feature com mockups do produto; login/registro em split com painel de marca; catálogo em cards com busca e filtro por tipo; "Conectar por URL" para MCP remoto; snippets por cliente; saúde por MCP (Saudável/Atenção/Instável) no painel de uso.
- App em light, flat, hairlines, Geist; landing e painel de marca em dark (`.ink`).

---

## 12. Requisitos não funcionais

- `list_mcp_tools` p95 < 150 ms (cache).
- Overhead do hub em `call_mcp_tool` p95 < 100 ms (excluindo upstream e cold start).
- Cold start stdio aceito até 15 s; mostrado no log.
- Health checks: `/api/health`, `/mcp/health`, runner interno.
- Logs estruturados JSON, sem segredos.
- Testes: unit + e2e da api; testes de integração do mcp com MCP fake stdio e HTTP; teste de escape do sandbox (acesso a rede interna e FS de outra instalação devem falhar).

---

## 13. Plano de entrega (fases)

0. **Fundação**: monorepo, Dockerfile, compose, Caddy, health checks, deploy vazio no Coolify; validar nsjail no host.
1. **Contas**: registro, confirmação Resend, login, MFA, rate limit.
2. **Instalações remotas**: HTTP/SSE com headers, cache de tools.
3. **Credenciais + endpoint MCP**: tokens, `list_mcp_tools`, `call_mcp_tool`, logs.
4. **Runner stdio**: sandbox, ciclo de vida, templates, catálogo, moderação.
5. **OAuth**: hub como authorization server; OAuth upstream.
6. **Conta e admin**: exclusão/exportação, painel admin.

---

## 14. Registro de decisões (ADR)

| # | Decisão | Motivo |
|---|---------|--------|
| ADR-01 | Um compose no Coolify + Postgres + Redis | Simplicidade operacional. |
| ADR-02 | Gateway Caddy no compose | Roteamento de path versionado e previsível. |
| ADR-03 | SaaS público, tratado como multi-tenant hostil | Decisão do dono. |
| ADR-04 | Stdio só via template aprovado, em nsjail | `npx` livre é execução de código arbitrário. |
| ADR-05 | Versão de pacote sempre fixada | Evita supply chain via update. |
| ADR-06 | Template ≠ Instalação; várias instalações por template | Contas diferentes do mesmo serviço. |
| ADR-07 | Escopo por instalação inteira na v1 | Simplicidade; `allowedTools` reservado. |
| ADR-08 | `list_mcp_tools` com descoberta progressiva | Contexto mínimo no agente. |
| ADR-09 | Token manual + OAuth unificados em `AccessGrant` | Uma lista, uma revogação. |
| ADR-10 | Só tools na v1 | Escopo. |
| ADR-11 | Log sem payload, 30 dias | Payload pode carregar dados de terceiros. |
| ADR-12 | Sem cobrança na v1 | Decisão do dono. |
| ADR-13 | Stack do Time Tracking | Reuso e familiaridade. |
| ADR-14 | Nome Plugway, domínio `plugway.lecabe.com.br`, prefixo de token `plw_` (OAuth: `plw_oa_`, refresh: `plw_rt_`, client: `plwc_`) | "Portus" colidia com o Portus Gateway (gateway MCP em Rust) e o Portus da SUSE. Plugway = "o caminho por onde tudo se pluga"; sem conflito de software encontrado em nov/2026. |
| ADR-16 | Jobs com `@nestjs/schedule` em vez de BullMQ | Volume da v1 não justifica fila; um processo a menos. |
| ADR-17 | OAuth upstream: app do usuário > app do template > DCR | Cobre provedores sem DCR sem depender do admin. |
| ADR-18 | DCR do hub (`POST /register`) roteado só em POST no Caddy | `GET /register` é a página de cadastro do web. |
| ADR-15 | Sem quotas na v1 | Decisão do dono. Risco aceito: um usuário pode subir muitos processos stdio; só o idle-kill e os limites por processo contêm. |
| ADR-19 | Endpoints REST nativos via MCP oficial `plugway-rest` (`transport=builtin`) | Permite comunicação via MCP e REST mantendo o hub estritamente com 2 tools (`list_mcp_tools` e `call_mcp_tool`). Endpoints validam `body` contra `inputSchema`, expõem `outputSchema` na descoberta, suportam mapeamento de path/query params e mesclam cabeçalhos padrões (protegendo cabeçalhos marcados como `secret` contra sobrescrita pelo agente). |
| ADR-20 | Acumulador de tokens por conta, com trigger PostgreSQL após inserção de `CallLog` e backfill transacional | Evita perda pela retenção, dupla contagem na migração e alteração dos caminhos de logging; API retorna BigInt como strings decimais. |
| ADR-21 | Escopo granular por tool e por endpoint REST em `AccessGrantInstallation` (`allowedTools` e `allowedEndpoints`) | Permite restringir quais tools de cada MCP e quais endpoints REST (no MCP `builtin`) uma credencial (token ou OAuth) pode descobrir e executar. `null` mantém compatibilidade (todos, inclusive futuros); array restringe `list_mcp_tools`, `list_api_endpoints` e bloqueia em `call_mcp_tool` sem vazar slugs/identificadores não autorizados. |
| ADR-22 | Company criada por gatilho no banco, com `companyId` aceitando vazio e preenchido por gatilho | Roda na mesma transação do cadastro e cobre qualquer caminho de criação, inclusive a versão anterior do Plugway sobre o banco migrado. A migração só acrescenta. |
| ADR-SBX-01 | Preparar o sandbox no entrypoint e verificar as proteções vigentes antes de admitir chamadas | O estado das regras preparadas fica fora das instalações, acessível ao diagnóstico chamado separadamente. A sonda de partida verifica o nsjail, mas não substitui a verificação da proteção antes de executar. |
| ADR-SBX-02 | Rede de cada processo por `pasta`, com regra de firewall por uid e por gid | O nsjail já inicia e encerra o `pasta` junto com o processo, sem criar interfaces ou rotas no contêiner. Quem abre a conexão no contêiner é o `pasta`, e não o processo: por isso a regra por gid é obrigatória. Custo por processo: cerca de 12 MB fora do limite do jail, contados no teto do contêiner. |
| ADR-SKILLS-01 | Adicionar três operações estáveis ao gateway | A descoberta de skills funciona em conversas abertas. A regra de cinco ferramentas em §8 substitui o limite histórico de duas em ADR-08, ADR-19 e ADR-EVO-01. |
| ADR-EVO-01 | Preservar exatamente as duas tools públicas do hub durante a evolução; novas capacidades por MCPs nativos ou contratos internos | Compatibilidade com consumidores atuais e redução do contexto; reafirma ADR-08/19. Processo incremental descrito em §16. |

---

## 15. Perguntas em aberto

- As medições desta seção são de 2027-01-01, em Docker local, com a imagem do `Dockerfile`. Por falta de memória, os estágios do nsjail e da compilação foram construídos antes, à parte e com ajustes; a construção em um só comando falta conferir. No servidor, esta imagem ainda não foi medida.
- Host do Coolify permite as capabilities do nsjail? A imagem passou em Docker local; rodar `selftest` após cada deploy que mude o runner. O `selftest` só informa o resultado; quem recusa pacotes são as conferências de RN-SBX-01. Se o `selftest` não sair com código 0 e o resumo completo, parar o runner e mantê-lo parado, também contra novos deploys ([DEPLOY.md](DEPLOY.md#privilégios-do-runner)), até a correção passar em uma cópia descartável. Se o host não suportar a proteção, o runner segue parado até a comparação de alternativas, como um perfil AppArmor só do runner ou gVisor (`runsc`), ser decidida e registrada em §14. Nenhuma proteção é retirada antes disso.
- O runner pode perder `SYS_ADMIN` depois da partida? Os processos dos pacotes já não o recebem, o que o `selftest` confere. Localmente, um runner sem ele depois da preparação passou na sonda inicial. Falta confirmar no servidor: em hosts Ubuntu com `kernel.apparmor_restrict_unprivileged_userns=1`, seria preciso carregar antes um perfil AppArmor que permita `userns` e montagens ao runner. A mudança acrescentaria `SETPCAP` e um `setpriv` no fim do entrypoint para descartar `SYS_ADMIN` e `MKNOD`.
- O runner precisa de `systempaths=unconfined`, `apparmor=unconfined` e da regra de dispositivo `c 10:200`? No Docker local, a sonda inicial passou sem o primeiro e sem a regra; o segundo não pôde ser testado, porque o host local não usa AppArmor. Conferir os três no servidor antes de retirar.

---

## 16. Processo SDD e evolução

O [SDD-EVO-001](docs/SDD-EVO-001.md) registra o roadmap E0–E13, dependências, gates de release, decisões a validar e matriz inicial de regressões. É planejamento, não aprovação automática de alterações de comportamento. As regras e ADRs desta SPEC (inclusive RN-06/08/10/11/14 e ADR-07/15/19/20) permanecem vigentes até revisão explícita.

- **RN-EVO-001** Cada mudança de contrato deve ser rastreável a requisito, critérios de aceite, teste, issue e PR; registrar ADR quando houver decisão arquitetural ou alteração de política. Atualizar a SPEC ou documento normativo referenciado e obter aprovação da mudança antes de alterar código. Não sobrescrever regras vigentes para acomodar a implementação.
- **RN-EVO-002** O hub expõe seis operações fixas (§8), inclusive para credenciais com escopo vazio. As permissões vigentes filtram os resultados de descoberta e as operações sobre cada recurso.
- **RN-EVO-003** Testes de desenvolvimento/CI usam recursos descartáveis e credenciais sintéticas, nunca segredos ou APIs de produção. Fixtures sem saída externa por padrão; testes de rede isolados e controlados são a exceção explícita. Evidências não contêm segredos.

### Ciclo de entrega

Uma entrega por vez: investigar o entorno, definir requisitos/ADR e aceite, desenvolver em branch dedicada, validar e abrir PR. O responsável pelo produto revisa e realiza o merge; deploy bem-sucedido e validação funcional explícita pelo responsável são condições adicionais para **Aceito**. Não iniciar o ticket seguinte antes do aceite; não fechar a issue automaticamente no merge. Registrar falhas pré-existentes e limitações sem confundi-las com testes verdes. Bloquear publicação de capacidade que possua P0 relacionado em aberto.

E0-01 estabelece apenas a fundação documental. E0-02 deve registrar baseline executável (commit, versões, build/typecheck, ambiente isolado, no mínimo 12 regressões automatizadas dos contratos REST/MCP e CRUD, CI e smoke), conforme matriz do roadmap. As demais etapas não são autorizadas por esta inclusão.

A execução do baseline E0-02, matriz automatizada, ambiente descartável e decisão de ferramenta de testes estão descritas em [BASELINE-E0-02](docs/BASELINE-E0-02.md) (ADR-EVO-16). Resultados são evidência de CI, não declaração antecipada de sucesso; smoke completo e aceite permanecem obrigatórios.

### E1-01 — Política de egress REST (ADR-EVO-04)

- **RN-EVO-010** URLs remotas HTTP(S) não podem conter userinfo, fragmento, caracteres de controle ou authority dinâmica; o executor REST só conecta IP globalmente roteável por padrão. Bloquear IPs reservados/especiais, IPv4-mapped IPv6, DNS misto e falha de resolução. `ALLOW_PRIVATE_UPSTREAMS=1` é exceção estritamente local, apenas loopback com NODE_ENV=development ou teste descartável explicitamente autorizado; fora disso falhar startup. Credenciais e headers protegidos exigem HTTPS com verificação normal de certificado, exceto fixture loopback nessa condição.
- **RN-EVO-011** Cada conexão REST resolve e autoriza o conjunto completo de IPs, seleciona um endereço aprovado e conecta diretamente a esse IP, sem nova consulta DNS, preservando Host, SNI e identidade TLS do hostname configurado. Não usar proxy de ambiente nem pool de conexões para esse transporte. Redirect somente mesma origem (scheme/host/porta); negar cross-origin inclusive sem credencial, downgrade e destino inválido antes do próximo request. Limitar a cinco redirects e cancelar resposta descartada. Classificar credenciais por nome e flag secret; rejeitar headers duplicados por casing, não encaminhar hop-by-hop/proxy auth, não sobrescrever header protegido configurado.
- **ADR-EVO-04 (E1-01):** usar HTTP(S) nativo Node com conexão direta ao IP aprovado e TLS verificado pelo hostname original, sem dependência externa nem proxy novo; política conservadora de redirect mesma origem. HTTP público sem credenciais permanece válido. Alteração incompatível deliberada: endpoints HTTP com headers protegidos/sensíveis e redirects cross-origin deixam de funcionar; migrar para HTTPS e URL final revisada. Não liberar redes privadas em produção; futuro conector privado exige ADR. Em falha de conexão não tentar outro IP automaticamente (evitar duplicar mutação). A política de URL/IP comum também se aplica aos MCP remotos, mas pinning de socket e redirects do SDK HTTP/SSE/OAuth não são garantidos por este incremento. Deadline total, sanitização e limites de payload pertencem a E1-02. Sem alegação de egress firewall.
- **Aceite T05–T10:** rejeição de URLs e IPs especiais/mistos; resolver falso e socket observado (Host preservado, sem segunda resolução); fixture HTTP de loopback para testar redirects/downgrade e header protegido, zero hits no destino bloqueado; regressões E0 verdes. Testes TLS de hostname/CA e smoke no deploy são evidências separadas quando disponíveis. Nenhuma credencial real.

Detalhes de compatibilidade, smoke e rollback: [E1-01-EGRESS](docs/E1-01-EGRESS.md).

### E1-02 — Limites e segurança de resposta REST

- **RN-EVO-012:** deadline monotônico único de 1–60s, iniciado antes da preparação, abrange resolução DNS, todos os hops e leitura/descompressão. Cancelar sockets e streams, impedir I/O tardio após resolução abandonada. Abort do cliente não desfaz efeitos remotos: timeout após início de envio indica resultado potencialmente desconhecido. Sem retries. Limites: corpo de saída 1 MiB, resposta descomprimida 2 MiB, até 30 headers efetivos fornecidos/configurados (excluindo defaults do transporte), valor de header 8192 bytes, 50 parâmetros efetivos de URL incluindo repetições, URL final 8192 bytes, schema 64 KiB, profundidade de JSON 32. **Arquivos na resposta (31/12/2026):** na chamada do agente, resposta 2xx que traz arquivo (tipo de mídia binário ou campo Base64 a partir de 16 KiB) pode ter até 25 MiB. O arquivo fica no disco do hub por 1 hora (teto de 500 MiB no total, sai o mais antigo) e o campo vira `{ fileUrl, contentType, bytes, expiresAt, note }`, com link de 256 bits que abre sem login. O resto do corpo segue o limite de 2 MiB. Nada é guardado com metadata_only nem quando o conteúdo decodificado leva credencial conhecida. Até 3 respostas acima de 2 MiB ficam na memória por vez. Rejeitar excesso de entrada antes de conexão; resposta excessiva não retorna prefixo parcial.
- **RN-EVO-013:** erros REST públicos têm código estável e mensagem fixa, sem dados ou mensagens brutas do upstream, stack, URL sensível ou valores de headers. Hub mantém trace correlacionado ao CallLog; teste administrativo devolve trace e registra evento técnico mínimo de falha sem payload. Sem logging de headers/body. Em qualquer resposta HTTP não-2xx, manter status e ok=false, omitir corpo. Com headers protegidos/credenciais, metadata_only devolve body=null, URL reduzida à origem e contentType=null; redacted_body, padrão dos endpoints novos (ver ajuste na ADR-EVO-17), entrega o corpo de sucesso, suprimindo o corpo integral se contiver valor sensível conhecido (literal, credencial Bearer/Basic, URL-encoded ou base64). Não retornar corpo truncado. Esta detecção não cobre transformações arbitrárias ou dados sensíveis desconhecidos. Agente não altera política. Sem credenciais, respostas 2xx dentro dos limites mantêm contrato; erros e excesso sempre omitem corpo. Campos aditivos code, redacted, truncated, outcomeUnknown e traceId conforme aplicável.
- **ADR-EVO-17:** default seguro aplicado também aos endpoints legados com credenciais (migration aditiva de responsePolicy). Proprietário pode optar por redacted_body após revisar o destino; mudança de URL restaura metadata_only salvo opção explícita na mesma edição. **Ajuste de 31/12/2026, pedido pelo responsável:** endpoint novo nasce com redacted_body, em qualquer forma de criação; os existentes não mudam, e o default da coluna segue metadata_only. Sem alterar grants, quotas ou duas tools. API de teste e MCP usam mesmo executor. DNS do SO não pode ser interrompido de forma confiável; aguardar de modo abortável e nunca iniciar socket após cancelamento. Limite de parser administrativo existente continua mais restritivo. Sanitização de upstream MCP externo, auditoria administrativa durável e proteção de parâmetros/referências pertencem a etapas específicas.
- **Aceite T11/T12:** fixture com atraso DNS, redirect e body lento, cancelamento e ausência de I/O tardio; limites de entrada/saída e resposta comprimida; sentinela sintética ausente de erros, corpo protegido, URL, retorno administrativo/MCP e CallLog. Regressões E0/E1-01 e migration vazia/populada verdes.

Detalhes de compatibilidade e deploy: [E1-02-REST-BOUNDS](docs/E1-02-REST-BOUNDS.md).

### E2-01 — Fundação persistente de Secrets & Variables (D01, D02, D04)

- **RN-EVO-020 — tenant:** StoredValue pertence exclusivamente ao userId autenticado (sem workspace, compartilhamento ou acesso privilegiado global). Nome único por usuário, inclusive entre tipos. Mesmo nome em contas distintas é permitido.
- **RN-EVO-021 — identidade:** id, userId, name, kind e createdAt imutáveis; name deve seguir ASCII `^[A-Z][A-Z0-9_]{0,63}. Tipos secret e variable. A alteração de nome/tipo exige novo valor, atualização de referências e exclusão do anterior.
- **RN-EVO-022 — persistência:** secret guarda exclusivamente ciphertext AES-256-GCM no envelope v1 existente (RN-08); variable guarda exclusivamente value não confidencial. Colunas mutuamente exclusivas, secret não vazio, variable pode ser vazia. Limites de segurança de armazenamento: descrição 500 caracteres, variável até 8192 bytes, envelope até 16384 bytes. Nenhuma cota por conta. CHECK SQL valida formato/consistência, não autentica o ciphertext; cifra/validação criptográfica e limites de plaintext são E2-02.
- **RN-EVO-023 — origem:** secret exige de 1 a 50 origens HTTPS exatas distintas, sem wildcard, credencial, path/query/fragmento; variable não tem allowlist. Banco rejeita estrutura evidentemente inválida; canonicalização WHATWG, validação de host/porta e política de rede E1 são obrigatórias no core E2-02/E3 antes de salvar/usar. Nunca autorizar por prefixo, sufixo ou DNS sozinho. A allowlist não autoriza execução nesta etapa.
- **RN-EVO-024 — revisão:** revision inteiro positivo inicia em 1 e toda atualização exige incremento unitário. CAS por (userId,id,revision) no core, transacional; conflito 409 na API futura. Trigger SQL impede alteração de identidade e revisão sem avanço; não substitui CAS no WHERE.
- **RN-EVO-025 — dependências:** RestEndpointStoredValueRef registra um par endpoint/valor por ID e userId, com duas FKs compostas que impedem cruzar tenants. Exclusão do endpoint remove referências; exclusão isolada de valor referenciado é rejeitada no commit (NO ACTION deferrable inicialmente deferred), preservando a exclusão integral de conta por cascata. E3 manterá referências e AST na mesma transação; E2-03 traduzirá conflito para 409. Não executar referências nesta etapa.
- **RN-EVO-026 — não exposição:** nenhum DTO, cache, descoberta, log ou exportação de conta passa a incluir valores ou ciphertext nesta entrega. Core/CRUD futuros expõem apenas metadados de secret, variável não confidencial conforme contrato; sem tool pública nova, sem runner ou microserviço novo. Nenhuma migração automática de headers legados.

**ADR-EVO-02 (tenant e identidade):** vault por userId e namespace único com identidade imutável. **ADR-EVO-03 (persistência):** colunas distintas e envelope v1 existente; AES-256-GCM e chave existente permanecem normativos, sem rotação nova. **ADR-EVO-05 (dependências):** relação relacional por ID com FK composta e bloqueio de exclusão, não inferir dependência por busca textual. AST, Where Used, política de origem efetiva e operações administrativas ficam para E2-02/E2-03/E3. Migration aditiva, sem acesso a produção na CI.

**Aceite E2-01 / T13–T20 (parte persistente) e T59:** migration vazia/populada e repetição; unicidade e isolamento; CHECK de tipo/payload/origens; imutabilidade e revisão; duas FKs compostas; conflito de exclusão, cascade do endpoint e exclusão completa de conta. Criptografia em execução, CAS no serviço, DTOs e uso real são aceites de tickets seguintes.

Detalhes de modelo, migração e aceite: [E2-01-STORED-VALUES-SCHEMA](docs/E2-01-STORED-VALUES-SCHEMA.md).

### E2-02 — Core de stored values (RN-EVO-020–026)

- Operações internas create/list/get/update/remove recebem userId confiável do chamador (futura sessão administrativa), nunca inferido do payload. Todas as consultas de domínio filtram o tenant; ausência e ID de outro usuário são indistinguíveis. DTO por projeção explícita: id, name, kind, description, allowedOrigins, revision, timestamps, valueSet; value somente para variable. Nenhum ciphertext nem plaintext de secret sai por CRUD. Não publicar rota/tool nesta etapa.
- Secret é string não vazia, até 8192 bytes UTF-8, sem caracteres de controle de header; variable não confidencial até 8192 bytes, inclusive vazia; nomes e tipos imutáveis. Descrição até 500 caracteres, não inserir segredos nela. Entrada estrita, sem campos de identidade/revisão em create nem alteração de tipo/nome. PATCH omitindo value preserva o ciphertext; enviar novo valor exige CAS, inclusive atualização de metadados. revision fornecida pelo chamador em update/delete; conflito estável, sem read-modify-write desprotegido.
- **Complemento ADR-EVO-03:** reusar AES-256-GCM, chave ENCRYPTION_KEY e envelope v1, com IV aleatório novo por gravação de secret. Novos stored values usam AAD contextual `["plugway:stored-value:v1",userId,id,name,"secret"]` (JSON UTF-8), sem fallback para ciphertext legado sem AAD. Vincula envelope à identidade imutável e impede transplante entre registros. Nenhuma alteração na cifra de headers, OAuth ou TOTP legados. Metadados/allowlist não fazem parte do AAD; autoridade do banco e updates CAS continuam necessários. Rotação da chave mestra fica em E13.
- Origens de secret: 1–50 distintas após canonicalização WHATWG; aceitar apenas authority HTTPS com slash raiz opcional, sem wildcard, userinfo, query, fragmento, path, host ambíguo, IP especial ou porta inválida; armazenar URL.origin. Validar resolução DNS completa pela política E1 (sem bypass privado para stored values) no cadastro/alteração da lista, com deadline de 5s; teste usa resolver sintético sem rede pública. Host autorizado não é garantia de permanência do DNS. Para resolver secret internamente, verificar tenant/id/tipo, origem exata e destino público atual antes de decifrar; devolver valor/revision e destino validado somente ao chamador interno. Em E3 usar esse destino ou revalidar e pinar o socket; não disponibilizar segredo ao agente, nem aceitar autorização de origem vinda dele. Variable resolve somente por ID e tipo; proteção no mapping E3.
- Delete por tenant/id/revision; dependência presente ou criada concorrentemente bloqueia (FK no commit), erro estável STORED_VALUE_IN_USE. Sem unlink implícito. Não logar valores ou propagar erros brutos de Prisma, DNS ou crypto. E2-03 mapeará códigos para HTTP 400/404/409/503. Where Used detalhado e eventos administrativos duráveis ficam em E3/E5.
- **Aceite E2-02:** testes de CRUD interno, isolamento, envelope/AAD/tamper, origem exata e DNS misto, resolução negada antes da cifra, rotação próxima chamada, CAS concorrente, FK delete e DTO sem sentinela/ciphertext. Sem migration, endpoint REST novo, CRUD HTTP ou UI. E2-01 continua sendo a estrutura persistente.

Contrato, erros e validação: [E2-02-STORED-VALUES-CORE](docs/E2-02-STORED-VALUES-CORE.md).

### E2-03 / E3 — Secrets & Variables (entrega consolidada, #16)

- **RN-EVO-026 (admin):** GET/POST /stored-values, GET/PATCH/DELETE /stored-values/:id e GET /stored-values/:id/where-used exigem sessão completa, CSRF nas mutações e tenant derivado de CurrentUser. PATCH/DELETE exigem revision, erros estáveis 400/404/409/503; não devolver secret/ciphertext. Export de conta inclui metadados e variables não confidenciais; sem export de envelope. Where Used revela apenas endpoints próprios.
- **RN-EVO-030:** template de header administrativo explícito via campo template (prefixos Bearer/Basic e separadores fixos opcionais + uma ou mais referências {{secrets.NAME}} ou {{variables.NAME}}); compilar tokens em AST por ID/nome/tipo. Apenas sintaxe estrita, sem recursão, sem código, sem referências em URL/schema/body ou inputs do agente. Headers referenciados sempre protegidos; secret exige HTTPS/origem autorizada. AST e literais armazenados no envelope cifrado de headers; DTO administrativo mostra somente template, não valor resolvido. O legado sem template continua literal. Nenhum valor referenciado em cache, descrição ou descoberta.
- **RN-EVO-031:** variável em path/query através de variableName no mapeamento administrativo (UI usa {{variables.NAME}}); persistir referência por ID, default vazio e resolução interna. Secret não permitido. Nome e alias de variável protegida reservados em params/pathParams/query e fallback GET body; colisões com outros mappings e aliases rejeitadas. Não permitir overrides por extras, casing ou valores duplicados. Path deve ocupar um placeholder configurado; rejeitar dot segments resolvidos. Query protegida substitui valor estático, sem duplicatas. Redirect com variável protegida em URL é negado para não perder restrições.
- **RN-EVO-032:** compilação e atualização da FK deduplicada acontecem na mesma transação serializável do endpoint; origem revisada em alterações de URL. IDs não são aceitos do cliente. Runtime exige referência existente, tenant/tipo correto, resolve por ID a cada chamada; E1 valida/pina destino, E2 valida origem/DNS antes da cifra, E1-02 aplica deadline/limites/sanitização. Capturar sentinelas dos componentes do secret além do header composto; proteger URL de retorno quando houver variável protegida. Falha de resolução bloqueia I/O. Não há cache de valor resolvido.
- **RN-EVO-033:** descoberta MCP omite AST, template, IDs e default de valores protegidos; somente nomes de parâmetros/cabeçalhos e marca protected. Cache de tool usa metadados seguros e reflete alterações do endpoint. Where Used deriva das FKs, não busca textual. Rotação mantém IDs e é observada na próxima chamada; alteração de allowlist pode bloquear endpoints existentes, sem fallback.
- **RN-EVO-034:** UI autenticada Secrets & Variables com criar/editar/rotacionar/excluir, filtros, revisão e Where Used; secret write-only, origem explícita, não mostrar ciphertext; picker no formulário REST para header/template e variável path/query. Novo cadastro sem migração automática de headers antigos.
- **RN-EVO-035:** testes integrados sessão/tenant, CSRF, CRUD, FK, compilação inválida/atomicidade, overrides, descoberta/cache, resolução, rotação, export e regressões E0–E2. Duas tools públicas preservadas. Esta entrega funcional E2-03/E3-01–05 foi consolidada por autorização do responsável; gate R1 completo ainda exige controles E4/E5 e smoke do responsável. Não declarar auditoria durável geral concluída.
- **ADR-EVO-06 (compilação):** reutilizar colunas existentes headers cifrado e urlParams JSON, AST estruturado e referências relacionais já migradas. Não introduzir serviço novo nem migration; administração não aceita AST bruto. Transação serializável e FK impedem referências perdidas; falha concorrente explícita, sem retry automático. Headers legados permanecem compatíveis, salvo tentativa deliberada de reconfigurar template inválido. Variáveis são declaradamente não confidenciais, mas os mapeamentos protegidos não expõem seus valores na descoberta.

Detalhes de uso, limitações e smoke: [E3-SECRETS-VARIABLES](docs/E3-SECRETS-VARIABLES.md).

**RN-EVO-030 (ajuste #18):** espaços ASCII opcionais dentro de `{{ ... }}` ao redor de `secrets.NAME` ou `variables.NAME` são aceitos. No salvamento administrativo, delimitadores de referência no campo value também iniciam compilação, inclusive quando template está nulo; o header torna-se protegido automaticamente. Sintaxe inválida, nome ausente, tenant/tipo incorreto, origem não autorizada ou conflito entre value/template falham sem alteração parcial. Delimitadores duplos em headers administrativos ficam reservados às referências; valores legados ainda não compilados ficam mascarados e bloqueiam execução até regravação administrativa válida. Nunca interpretar placeholders de headers/argumentos recebidos na chamada MCP. AST e FKs continuam obrigatórios.

### E7 — Agrupamento por Serviço (App) e Importação de APIs (OpenAPI, Swagger, Knuckles Scribe e Postman)

- **RestService (App):** entidade persistente por `userId` (`id`, `userId`, `slug`, `name`, `description`, `baseUrl`, `docsUrl`, `sourceFormat`) com unicidade `(userId, slug)`. `RestEndpoint.serviceId` é opcional (`onDelete: SetNull`), permitindo agrupar endpoints por serviço/app na UI (`/endpoints`), no seletor de escopo por credencial (`McpPicker`) e na descoberta do MCP `plugway-rest` (`list_api_endpoints({ service })` e `get_api_endpoint`), mantendo a interface de descoberta REST do hub.
- **RN-EVO-070 (Parser seguro sem rede):** `@plugway/core/openapi-import` analisa OpenAPI 3.0/3.1 (JSON/YAML), Swagger 2.0 (JSON/YAML) e Postman Collection v2.x (incluindo saídas do Knuckles Scribe) sem resolver `$ref` externos nem executar tags YAML customizadas. Limites: documento até 10 MiB, sem limite fixo de operações no preview ou no commit, schema resolvido até 64 KiB e profundidade máxima 16.
- **RN-EVO-071 (Não-sobrescrita, validação e importação assíncrona via SSE):** preview não altera banco. A importação assíncrona (`POST /api/rest-endpoints/import/jobs` + `GET /api/rest-endpoints/import/jobs/:jobId/stream` em SSE) valida todas as URLs (`assertPublicEndpointUrl` com cache de DNS por origem), slugs (`SLUG_RE`), unicidade de `urlParams`, limites de schema e colisões contra o banco antes de persistir em lotes (com rollback em caso de erro inesperado), nunca sobrescrevendo endpoints existentes.
- **RN-EVO-072 (Credenciais nunca importadas da spec):** esquemas de autenticação (`bearer`, `apiKey`, `basic`, `oauth2`) são apenas sinalizados para configuração manual pelo usuário com `secret: true` (cifrados em AES-256-GCM no commit); valores literais de tokens/chaves jamais são copiados da especificação.
- **RN-EVO-073 (Rascunho por padrão):** endpoints importados nascem com `enabled: false`, exigindo ativação posterior para exposição aos agentes.
- **RN-EVO-074 (Autenticação gerenciada por Serviço — OAuth 2.0 e Endpoint de Token Customizado):** `RestService` suporta `authType` (`none`, `oauth2_client_credentials`, `oauth2_authorization_code`, `custom_token`), armazenando `authConfig`, `authToken` e `authCodeVerifier` cifrados em AES-256-GCM (nunca retornados em DTOs). Todos os endpoints do serviço com `useServiceAuth = true` (padrão) herdam automaticamente o token injetado no cabeçalho configurado (exceto o próprio `authEndpointId`, prevenindo recursão), com redação obrigatória de segredos (E1-03), transporte pinado (E1-01), renovação proativa antes da expiração (`refreshMarginSec`), lock single-flight por serviço e até 1 retry transparente em `401` (ou `403` quando habilitado).
- **RN-EVO-075 (Cabeçalhos da instância na busca do token):** quando a instância de uma configuração de API obtém o token por um endpoint próprio (`custom_token` com `source = endpoint`), a busca e cada renovação enviam também os cabeçalhos secretos dessa instância (`instanceHeaders`), que substituem os de mesmo nome do endpoint, como na execução normal. Só entram os cabeçalhos da instância cujo token está sendo obtido, e só se o endpoint pertencer a ela e usar `useServiceAuth = true`. Quando a instância tem cabeçalhos salvos, o destino e cada redirecionamento precisam ficar na origem e no caminho da URL base; fora deles a busca é recusada antes do envio. Os cabeçalhos bloqueados na execução normal (como `Proxy-Authorization` e `Host`) também não saem na busca do token. O valor desses cabeçalhos não aparece em erro, `authLastError`, trace ou log, mesmo quando o provedor o devolve na resposta. O token por URL direta (`source = direct`) e os fluxos OAuth 2.0 seguem usando só os cabeçalhos e credenciais da própria configuração de autenticação.
- **ADR-EVO-09 (Auto-descoberta por link via transporte pinado E1-01):** `@plugway/core/api-discovery` permite colar o link raiz da API ou da documentação (Swagger UI incluindo `swagger-ui-init.js` de NestJS/Express, Knuckles Scribe, ReadMe com `ssr-props`/`/openapi`, Mintlify, Redoc, Scalar, RapiDoc, Stoplight Elements ou URL direta da spec), expondo `discoveredSpecs` quando o portal publicar múltiplas especificações na mesma origem. Toda requisição usa exclusivamente `pinnedHttpRequest` (DNS pinning, bloqueio de IPs privados/especiais, `GET` apenas, deadline total de 15s, teto de 1.5 MiB, no máximo 3 redirects same-origin e proibição estrita de seguir links de especificação cross-origin). Sem execução de JavaScript.
- **ADR-EVO-09 (Auto-descoberta por link via transporte pinado E1-01):** `@plugway/core/api-discovery` permite colar o link raiz da API ou da documentação (Swagger UI incluindo `swagger-ui-init.js` de NestJS/Express, Knuckles Scribe, ReadMe com `ssr-props`/`/openapi`, Mintlify, Redoc, Scalar, RapiDoc, Stoplight Elements ou URL direta da spec), expondo `discoveredSpecs` quando o portal publicar múltiplas especificações ou seções na mesma origem. Quando o portal não publica um arquivo OpenAPI/Swagger/Postman (como Stripe Docs em `/api`), executa crawler same-origin estritamente limitado (até 30 páginas filhas em concorrência controlada, preferindo versões `.md` leves quando disponíveis) para extrair endpoints, parâmetros e schemas de resposta sem jamais copiar credenciais literais. Toda requisição usa exclusivamente `pinnedHttpRequest` (DNS pinning, bloqueio de IPs privados/especiais, `GET` apenas, deadline total de 20s, máx. 3 redirects same-origin e proibição estrita de links cross-origin). Sem execução de JavaScript.

### OC — Conectores OAuth: conexão, documentação e segurança

Proposta em [OC-CONECTORES-OAUTH](docs/OC-CONECTORES-OAUTH.md), com análise prévia em [SEGURANCA-OAUTH-PREVIA](docs/SEGURANCA-OAUTH-PREVIA.md). Etapas OC-00 a OC-04: conectores oficiais definidos no código, com app OAuth do Plugway configurado por variável de ambiente, como caminho principal para provedores sem CIMD/DCR, guias de configuração e uso e vídeo por conector, e confiabilidade do refresh. Proposta aprovada com o merge do PR #51. Vigentes: RN-OC-001 a 003 e ADR-OC-02 (OC-01); RN-OC-010 a 014 e ADR-OC-03/04 (OC-02). OC-03 e OC-04 passam a valer após aceite. Os demais requisitos (RN-OC-004 em diante) e ADRs passam a valer quando a etapa correspondente for aceita. §9.2 e ADR-17 seguem vigentes, complementados pelos itens abaixo. Bloqueio: nenhum app OAuth compartilhado em produção antes do aceite de OC-01 (issuer fixado, egress fixado por IP no MCP remoto e no OAuth, erros sanitizados). OC-00 entrega apenas o script somente leitura `scripts/oauth-probe-report.mjs`.

**OC-01 (vigente):**

- **RN-OC-001:** client estático (do template ou do usuário) só envia secret, code e verifier ao token endpoint fixado e só envia o usuário ao authorization endpoint fixado. O pin do template fica em `Template.oauthIssuer`, `oauthAuthorizationEndpoint` e `oauthTokenEndpoint`, e é gravado quando o admin salva o app (com descoberta obrigatória). Templates legados são fixados na inicialização da API. O pin do app do usuário fica no config cifrado da instalação e é gravado no início do fluxo; instalações legadas aprendem o pin no primeiro refresh. Trocar o client apaga o pin. Divergência: nada é enviado, status `needs_auth`, código `OAUTH_ISSUER_MISMATCH`.
- **RN-OC-002:** transportes Streamable HTTP e SSE, descoberta OAuth, probe e `auth()` usam `upstreamFetch`: IP fixado por requisição (`pinnedHttpRequest`), redirect só na mesma origem (no máximo 5), prazo para os headers da resposta (75 s no transporte do MCP, acompanhando o limite de 60 s da chamada; 6 a 10 s na descoberta OAuth) e headers configurados na instalação enviados só à origem do MCP. Fecha a lacuna registrada em E1-01 "Limites" para o MCP remoto e o OAuth. O runner stdio continua fora deste controle.
- **RN-OC-003:** agente, `lastError` e `CallLog` recebem código estável (`NEEDS_AUTH`, `OAUTH_ISSUER_MISMATCH`, `OAUTH_ERROR`, `OAUTH_CLIENT_REQUIRED`, `UPSTREAM_UNAUTHORIZED`, `UPSTREAM_NOT_FOUND`, `NETWORK_POLICY`, `UPSTREAM_TIMEOUT`, `UPSTREAM_UNREACHABLE`, `UPSTREAM_UNAVAILABLE`) e mensagem fixa, no formato `CÓDIGO: mensagem`. Erros OAuth expõem só o código RFC 6749 (ex.: `invalid_grant`), e erros de transporte só o status HTTP. Se o transporte fornece status HTTP, o corpo não pode determinar a classificação OAuth. O painel escolhe o aviso de diagnóstico pelo código. O log técnico usa uma linha por falha, com `trace_id` quando houver. Erros HTTP de transporte registram o status sem o corpo da resposta; outros detalhes passam por `redactSecrets`.
- **Aceite:** `tests/oc01-upstream-security.test.cjs` (17 testes, incluindo MCP real em Streamable HTTP e SSE pelo transporte fixado).

**OC-02 (guias e vídeo por conector):**

- **RN-OC-010:** `Template.setupGuide` (até 20 000 caracteres), `usageGuide` (até 8 000) e `videoUrl`, enviados com o template e moderados na fila existente. Uma nova versão parte dos valores da anterior. Migration `20261202030000_template_guides`, aditiva.
- **RN-OC-011:** `videoUrl` aceita só HTTPS de YouTube, Vimeo ou Loom e é gravado já normalizado para a URL de embed (`youtube-nocookie.com/embed`, `player.vimeo.com/video`, `loom.com/embed`). O painel revalida a origem antes de montar o iframe (`sandbox="allow-scripts allow-same-origin allow-presentation"`, `referrerpolicy=no-referrer`). O Caddy envia `Content-Security-Policy: frame-src` restrito a essas três origens e `frame-ancestors 'none'`, sem restringir scripts ou estilos.
- **RN-OC-012:** o markdown é renderizado por um componente próprio que só gera elementos React (nenhum HTML do texto é interpretado). Links só `https:`/`mailto:`, com `noopener noreferrer`. `{{callbackUrl}}` e `{{clientMetadataUrl}}` são substituídos pelo sistema.
- **RN-OC-013:** na página da instalação, o `setupGuide` aparece junto do aviso de diagnóstico sempre que o conector precisa de ação (`needs_auth`, erro, ou modo manual sem client). Os guias e o vídeo ficam na aba **Guia**, que só aparece quando há conteúdo. O admin vê os guias na revisão do template. O guia por provedor do código continua no formulário do app OAuth.
- **RN-OC-014:** `list_mcp_tools({ mcp })` inclui `usage` (`source: connector_author`, aviso de que é dado e não instrução, até 4 000 caracteres, `truncated` quando cortado). O guia não aparece na visão geral nem na busca por `query`. Instalação em `needs_auth` traz `reconnectUrl` na visão geral e na consulta por `mcp`.
- **Aceite:** `tests/oc02-connector-guides.test.cjs` (normalização e rejeição de vídeo, uso do agente, hub com banco, XSS no markdown e iframe só de origem permitida).

**OC-03 (conectores oficiais):**

- **RN-OC-040/041:** definições em `packages/core/src/official-connectors.ts` (os guias ficam em TS, não em `.md`, para seguirem no `dist` da imagem). Primeiro lote (Q26): Google Calendar, Docs, Sheets, Slides, Tasks, Contacts e Chat, GitHub e Slack. Canva fica para quando a URL do MCP for confirmada. Credenciais em `PLUGWAY_OAUTH_<GOOGLE|GITHUB|SLACK>_CLIENT_ID/_SECRET`, repassadas pelo compose a `api` e `mcp`.
- **RN-OC-001 aplicado aos oficiais:** o código fixa só o **issuer**. Na sincronização, os endpoints são descobertos a partir do próprio issuer (nunca a partir do MCP), exigindo que os metadados declarem o mesmo issuer. Oficial nunca aprende pin no primeiro uso.
- **RN-OC-042/045:** sincronização na inicialização da API, idempotente. Na primeira vez, o oficial substitui (`supersedesId`) o template da comunidade com a mesma URL e herda o logo. Mudança de URL, escopos ou parâmetros gera nova versão.
- **RN-OC-043/044:** coluna `official`, selo **Oficial** no catálogo (depois das tools nativas), slugs reservados, oficiais somente leitura no painel e nas ferramentas admin do MCP.
- **RN-OC-046:** oficial sem credencial ou sem pin fica oculto, e o template da comunidade que ele substituiu volta a aparecer. Aba **Admin** → **Conectores oficiais** lista a situação e as variáveis pendentes (só nomes).
- **RN-OC-047:** não se cadastra nem se troca app OAuth em template da comunidade. Os existentes continuam até serem removidos.
- **Migração:** atualizar uma instalação para o oficial descarta os tokens do client antigo (status `needs_auth`), salvo se o usuário usa o próprio app.
- **Q22–Q31:** escopos sem nenhum escopo restrito do Google; Drive, Gmail e Google Cloud ficam com "use seu próprio app"; `state` de 15 min; script de probe na imagem da API (`node scripts/oauth-probe-report.mjs`).
- **Aceite:** `tests/oc03-official-connectors.test.cjs`. Guia de configuração no Coolify: [OAUTH-APPS-COOLIFY](docs/OAUTH-APPS-COOLIFY.md).

**OC-04 (confiabilidade do refresh):**

- **RN-OC-030:** confirmado no SDK 1.32: num `invalid_grant` ele chama `invalidateCredentials('tokens')` e tenta de novo, o que apagava o token novo salvo por outro processo. Agora, antes de cada refresh (gancho `addClientAuthentication`), o provider obtém a trava `UpstreamOAuthToken.refreshLockUntil` (30 s, espera de até 10 s, compartilhada por `api` e `mcp` via banco; desvio do Redis previsto na proposta, porque o core não tem cliente Redis) e relê o token: se outro processo já renovou, usa o refresh token novo. `saveTokens` libera a trava. `invalidateCredentials('tokens')` só apaga se o token ainda for o que falhou (compare-and-swap).
- **RN-OC-031:** já coberto pelo SDK: após `invalid_grant`/`invalid_client`, ele tenta de novo, cai no fluxo de autorização e devolve `UnauthorizedError`, que vira `needs_auth`. No refresh proativo, a revogação vira `needs_auth` explicitamente.
- **RN-OC-032:** job da API (a cada 10 min) envia um e-mail ao dono quando a instalação cai para `needs_auth` com código `NEEDS_AUTH`, `OAUTH_ERROR` ou `OAUTH_ISSUER_MISMATCH` (ações do usuário não têm código e não avisam). No máximo um e-mail por instalação a cada 24 h. O nome do conector é escapado.
- **RN-OC-033:** job da API (a cada 5 min) renova tokens que expiram nos próximos 10 min, usando só o refresh do SDK (não o `auth()` completo, que numa falha transitória iniciaria um novo login). Falha transitória mantém o status e os tokens e libera a trava; falhas de conexão, timeout ou HTTP 5xx na descoberta OAuth entram na mesma pausa de 15 min da varredura de tools (CU-09). Um `invalid_grant` que veio só da corrida não derruba a instalação.
- **RN-OC-034:** trigger no Postgres grava cada mudança de status de `Installation` em `InstallationStatusEvent` (de, para e código do `lastError` sanitizado, sem texto), com retenção de 30 dias junto com os logs.
- **Aceite:** `tests/oc04-oauth-refresh.test.cjs`, incluindo dois refreshes simultâneos contra um provedor que rotaciona o refresh token (o teste falha sem a trava).

### SK-01 — Melhorias de skills (após OC)

- `search_skills` devolve `available`: quantas skills a credencial pode usar (as `explicitOnly` contam só quando o nome bate exatamente), para o agente não supor que só existem as `results` retornadas.
- `read_skill` marca as dependências fora do grant com `reason: "not_granted"` (o `skillId` continua `null`).
- O manifesto de uma revisão (imutável) fica em cache no processo `mcp` (16 revisões, as mais antigas saem primeiro). A autorização continua consultando o banco a cada chamada.
- O cache de embeddings da busca semântica descarta só os vetores mais antigos. Antes, ao estourar o limite, ele apagava tudo, inclusive os vetores da própria chamada, e a busca semântica falhava nessa chamada.
- Fora desta etapa, até haver medição (p95 de `read_skill` e `search_skills` no `CallLog`): metadados de skill materializados por revisão, espera em vez de `BUSY` no leitor de arquivos e bloco padrão maior em `read_skill`.

### PERM-01 — Company e permissões, entrega 1: company automática

Documento: [docs/PERM-01-COMPANY.md](docs/PERM-01-COMPANY.md). Regras: RN-COMP-01 a RN-COMP-08 (§7), ADR-22 (§14), CU-17 (§6).

- Tabelas `Company` e `AuditLog`; `companyId` em `Installation`, `RestService`, `RestEndpoint`, `RestApiDefinition`, `SkillPackage`, `StoredValue` e `AccessGrant`. A migração preenche a company de cada conta e de cada recurso sem alterar nenhuma coluna existente.
- Gatilho `User` cria a company na mesma transação; gatilhos nos recursos preenchem `companyId` quando a gravação da versão anterior o omite.
- Core: `canUse` e `canManage`, mais gravação de auditoria. API: `GET`, `POST` e `PATCH /api/company`. Web: página Company, com nome editável só pelo dono.
- Fora desta entrega: membros, convites, transferência, teams, credenciais por pessoa e cache de permissões. Entram nas entregas seguintes do plano PORT-24; membros ainda não usam recursos.
- **Aceite:** `tests/company-migration.test.cjs`, `tests/company-signup.test.cjs`, `tests/company-management.test.cjs` e `tests/company-permissions.test.cjs`; telas em `tests/company.browser.py`.
