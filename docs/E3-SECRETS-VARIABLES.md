# E2-03 / E3 — Secrets & Variables: operação e interface

Referência: [issue #16](https://github.com/Lecabe-Tech-Company/portus/issues/16), SPEC RN-EVO-026/030–035, ADR-EVO-06. Base `fc045e7ef0050f13fa76d264b5e564fd8d7adfe9` (inclui alterações de escopo REST já mergeadas pelo responsável). Entrega consolidada por autorização explícita.

## Uso

1. No menu **Secrets & Variables**, crie um Secret (ex.: GITHUB_TOKEN), valor write-only e origem HTTPS exata (ex.: https://api.github.com), ou Variable não confidencial (ex.: COMPANY_ID).
2. Em **Endpoints REST**, adicione header Authorization e escolha o Secret no seletor. O template resultante é `Bearer {{secrets.GITHUB_TOKEN}}`. Headers aceitam tokens de secrets/variables, prefixos Bearer/Basic e separadores fixos (espaços, : ; , = . _ -); outros literais devem ser cadastrados separadamente. Não misture credenciais literais com referências. A configuração é compilada por ID, não executada como linguagem.
3. Para path/query, escolha uma Variable no mapping. Path requer placeholder existente, nome/alias simples ASCII sem dot/bracket, valor não vazio nem "."/".."; query substitui valor estático. O agente não pode sobrescrever nome ou alias por params/pathParams/query/GET body (incluindo casing e variantes de bracket/dot). Redirect com variável protegida é negado.
4. **Onde é usado** lista endpoints por FK. Edite o Secret, informe novo valor e salve; a revisão avança e a próxima chamada usa a nova cifra. Referências continuam válidas. Excluir referenciado retorna 409; remova os vínculos primeiro.
5. Para API confiável, habilite explicitamente a política de corpo de resposta sanitizado se necessário. Headers referenciados são sempre protegidos e tratados conservadoramente como sensíveis (inclusive variables em header), logo a política E1-02 se aplica. Secrets nunca são resolvidos para URL/body; variables path/query não são confidenciais e podem aparecer no corpo de resposta do upstream, mas não na descoberta nem URL de retorno.

## API e persistência

- GET/POST /stored-values; GET/PATCH/DELETE /stored-values/:id; GET /stored-values/:id/where-used. Sessão completa + CSRF, userId da sessão, revisão em PATCH/DELETE; retorno metadata, variable pode incluir value, secret não inclui value/ciphertext. Cache-Control no-store. Export conta inclui metadados, sem ciphertext.
- Headers API: template opcional, secret:true, value vazio; template:null + novo literal substitui referência. Header literal existente continua como antes. Mapping API: variableName opcional; sem AST/ID vindo do cliente. Secret só em HTTPS autorizado. AST e vínculos são gravados na mesma transação serializável, com verificação de updatedAt no PATCH; alteração da URL revalida as referências. Não existe migração automática de headers antigos. Se houver erro, nenhuma alteração parcial.
- Runtime verifica FKs, tipo, tenant, origem/DNS antes de decifrar, resolve valores por ID sem cache de plaintext; E1 pinning e deadline permanecem. Reutilização em múltiplos headers usa snapshot do valor naquela chamada; rotação observada na próxima resolução. Snapshot em voo pode completar com valor anterior. Sem fallback ou retry.
- Cache/descoberta omitem AST, template, ID e valor referenciado; apenas marca protected. DTO administrativo devolve template seguro e nome da variable, nunca valores resolvidos de secret. Duas tools públicas mantidas.
- Não há migration adicional, serviço, dependência, quota ou mudança de schema. E2-01 é pré-requisito. Gate R1 exige controles E4/E5 e aceite de deploy; auditoria durável geral e release não estão declarados concluídos.

## Validação

Quatro testes integrados adicionados à baseline (CRUD/CSRF/tenant/CAS, variável path/query/header real loopback e overrides, compilação atômica, secret reutilizado/rotacionado com HTTPS e DNS simulados restritos a hostname fixture, cache/export). A fixture de secret usa transporte simulado, não envia credenciais à rede; E1-01 cobre TLS/pinning real local e E2-02 cobre autenticação AAD e DNS misto. Sem conexão pública no CI. Regressões anteriores e migrations incluídas.

Pós-deploy: criar variável sintética, criar secret para origem HTTPS controlada pelo responsável, vincular em dois endpoints, testar pelo painel e agente, confirmar Where Used e bloqueio de exclusão, rotacionar, repetir teste, revisar política de corpo e tentar sobrescrita protegida. Verificar ausência de sentinela na descoberta e logs. Revisar UI em desktop/mobile e healthchecks. Não usar credencial real em screenshots/logs de teste. Roll-forward em falha; não voltar a binário que ignora AST (pode executar configuração incorreta), desativar endpoints referenciados até correção. Não apagar tabelas ou ciphertext.

Limitações: CI é a evidência automatizada; não há navegador ou deploy verificado nesta sessão. DLP não é garantia contra upstream malicioso, conforme E1-02. Sem compartilhamento/workspace, keyring, secret em URL/body, templates arbitrários ou edição de nome/tipo. Gate E4/E5, auditoria e revisão pós-deploy permanecem.

### Ajuste #18 — referência digitada no valor

Tanto `Bearer {{ variables.TESTE }}` quanto `Bearer {{variables.TESTE}}` são aceitos diretamente no campo Valor do cabeçalho, além do seletor. Ao salvar, o backend compila a referência por ID, registra Where Used e protege o header. A forma canônica sem espaços será exibida no template. Para headers antigos salvos como literal, reabra o endpoint, salve novamente e teste; até a regravação, delimitadores não compilados bloqueiam a execução. Sintaxe inválida ou inexistente não é encaminhada literalmente. Sem migration automática nem resolução de referências enviadas pelo agente.

## Query padrão oculta

Em **Endpoints REST → Query padrão (oculta do agente)**, cadastre pares nome/valor que vão em toda chamada. O valor pode ser literal (`json`) ou usar Secrets e Variables do Plugway, sozinhos ou misturados com texto (`t-{{variables.EMPRESA_ID}}`, `{{secrets.API_KEY}}`); o seletor "Inserir referência…" insere o token.

Secret em query oculta segue as mesmas regras do header: só em endpoint HTTPS cuja origem está autorizada no Secret, conferida ao salvar e a cada chamada. Com Secret na URL, redirecionamento é negado, a URL de retorno volta só com a origem e o valor é mascarado no corpo de resposta. O upstream recebe o Secret na query string, então use esta opção só para APIs que exigem a chave na URL (ex.: `?api_key=`); quando a API aceita header, prefira o header.

- O agente não vê essas queries: `get_api_endpoint`, a lista de endpoints e a URL de retorno (que volta só com a origem) as omitem.
- O agente não consegue mudá-las: chaves equivalentes enviadas em `query`/`params` (qualquer caixa, com ou sem `[]`) são descartadas em silêncio e o valor configurado é usado.
- O nome não pode repetir outra query oculta nem coincidir com o nome ou alias de um parâmetro que o agente informa.
- Secrets e Variables são compilados por ID e entram no Where Used, como nos headers. Pelo MCP de administração só dá para cadastrar queries ocultas literais; as que usam referências são configuradas pelo painel.
