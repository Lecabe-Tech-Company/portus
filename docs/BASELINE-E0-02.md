# E0-02 — Baseline executável

Referências: [SPEC §16](../SPEC.md#16-processo-sdd-e-evolução), [SDD-EVO-001](SDD-EVO-001.md), [issue #4](https://github.com/Lecabe-Tech-Company/portus/issues/4).
Base: `f2d00a0ce6dd00563790dcfbd4ae2e792e19fc64` (merge de E0-01). Nenhuma mudança de comportamento do produto.

## ADR-EVO-16 — Testes nativos com Node

Proposta para revisão neste PR: usar `node:test` e `node:assert/strict` do Node >=24 sobre os artefatos compilados (sem dependência adicional de framework). A suíte atravessa o executor REST real, Prisma/PostgreSQL, Nest controller/guard/CSRF reais e MCP SDK com hub real. Não depende de serviços remotos, pacote stdio de terceiros ou modelo de embeddings. Trade-off: módulo Nest reduzido não testa boot integral do app; cliente do hub em memória não testa a camada HTTP/OAuth do hub; stdio fake testa o protocolo e processo local, não o sandbox nsjail. O runner real e o smoke Compose ficam explicitamente separados. Decisão D13 para testes somente; worker de workflows permanece pendente.

## Reproduzir

Node 24, npm compatível com lockfile, Docker Compose. Rodar a partir de um checkout limpo com o histórico completo do Git (`git fetch --unshallow` numa cópia rasa), porque `tests/company-migration.test.cjs` monta a versão anterior pelo histórico; não copiar .env de produção nem apontar para recursos existentes. As portas 55432 e 56379 precisam estar livres. Serviços de testes usam credenciais fictícias, portas loopback e tmpfs, sem volumes de produção.

```bash
git rev-parse HEAD
node --version
npm --version
ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm ci --include=dev --no-audit --no-fund
npm run prisma:generate -w @plugway/core
NEXT_TELEMETRY_DISABLED=1 npm run build
npm run typecheck

docker compose -p plugway-baseline -f tests/compose.yml up -d --wait
export DATABASE_URL=postgresql://plugway_test:plugway_test@127.0.0.1:55432/plugway_test
export REDIS_URL=redis://127.0.0.1:56379
export PLUGWAY_TEST_DISPOSABLE=1 NODE_ENV=test
npm exec -w @plugway/core -- prisma migrate deploy --schema prisma/schema.prisma
npm test
docker compose -p plugway-baseline -f tests/compose.yml down
unset DATABASE_URL REDIS_URL PLUGWAY_TEST_DISPOSABLE NODE_ENV
```

Não executar na sessão de terminal usada para produção. A suíte valida URL exata e opt-in antes de carregar Prisma; gera chave aleatória por processo; não usa secret real; instala guard de fetch com allowlist de origens de fixtures e redirects manuais; desliga embeddings. O bypass legado ALLOW_PRIVATE_UPSTREAMS é restrito ao processo de teste e necessário para fixture local. O guard é de teste, não firewall de OS nem correção E1. Instalação de dependências exige rede; requests de execução usam fixture local. Não exportar sentinelas nem dados de conta real. Migration B17 cria um schema com nome aleatório exclusivamente no banco descartável e limpa apenas esse schema.

CI: [baseline.yml](../.github/workflows/baseline.yml), Node 24, PostgreSQL 17, Redis 7; lockfile, generate, build, typecheck, migrate deploy e npm test. PR/main; nenhum deploy, secret, artefato de produção ou auto-merge. Execuções devem ser verificadas no GitHub Actions; falha não deve ser ignorada. O teste de migration populada é fixado à sequência até ADR-20 (baseline histórico), não pretende substituir regressões de migrations futuras.

## Casos

| ID | Escopo automatizado |
|---|---|
| B01–B02 | Path/query, aliases, default, extras, GET body |
| B03–B07 | POST válido/inválido, PUT/PATCH/DELETE, contador de requests |
| B08–B09 | Header protegido case-insensitive, DTO mascarado, preservação na edição |
| B10–B12 | 400/503, CRUD HTTP e sessão/CSRF/tenant, paridade teste admin vs MCP |
| B13–B14 | Grant sem instalação, endpoint de outro usuário, endpoint desabilitado, zero I/O |
| B15–B16 | Duas tools, busca lexical fallback, schema, chamada MCP HTTP real e trace; stdio fake com SDK |
| B17 | Banco vazio no CI; migration ADR-20 sobre schema populado e reexecução idempotente |
| B18 | Acumulador de tokens persiste após exclusão de log; isolamento |
| Fixture extra | Redirect, delay e guard de destino |

A suíte cobre regressão do comportamento atual, não a matriz de segurança E1–E13. Lacunas previstas: egress/DNS pin/deadline/redaction E1; escopo granular E4; auditoria E5; embeddings reais e desempenho E11. Não atestar segurança com esses resultados.

## Smoke completo e evidência

Após CI verde, em ambiente local descartável separado (DEPLOY.md), usar `npm run local:up`, conferir /api/health, /mcp/health e /healthz, executar selftest do runner e `npm run local:down`. Não reutilizar banco/Redis de produção. Se host não suportar nsjail, registrar bloqueio e evidência, sem desabilitar sandbox. Em deploy publicado, confirmar healthchecks e funcionalidade REST/MCP existente com dados de teste autorizados.

Manifesto: base fixada acima; versões efetivas e resultados constam nos logs da execução do workflow. Nesta preparação remota, execução local indisponível (Node 22, sem Docker e sem checkout autorizado do privado no ambiente de execução). Não declarar testes verdes até CI. O PR deve registrar resultados reais, pendências e issue de falha conhecida, se houver; aceite do dono e deploy são separados.
