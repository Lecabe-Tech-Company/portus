# SDD-EVO-001 — Evolução do Plugway

> Registro histórico. A v1 de skills ampliou as duas operações originais para cinco. O contrato vigente consta na [SPEC, seção 8](../SPEC.md#8-interface-mcp-do-hub).

> Roadmap de referência, consolidado para E0-01 a partir da proposta de 29/11/2026.
> Repositório: Lecabe-Tech-Company/portus (Portus é o nome histórico).
> Fonte normativa: [SPEC.md](../SPEC.md). Este documento não aprova funcionalidades futuras.
> Controle: [E0-01 / issue #2](https://github.com/Lecabe-Tech-Company/portus/issues/2).

## 1. Meta e limites

Evoluir o hub MCP e executor REST para infraestrutura de integração e governança de agentes: entregar capacidades, não credenciais. Manter exatamente duas tools públicas, `list_mcp_tools` e `call_mcp_tool`, e isolamento por usuário. Reusar monorepo, Postgres, Redis e deploy atual; novas infraestruturas exigem ADR. Autorização deve ser determinística no servidor; descrições e respostas de upstream são dados não confiáveis.

MVP: secrets reutilizáveis em headers HTTPS de origem explícita, variables não confidenciais em headers/path/query protegidos; sem secret em URL, host dinâmico, body, compartilhamento entre usuários, código arbitrário, cobrança ou execução de APIs escolhidas pelo agente. Nenhuma proposta de alteração das regras vigentes está aprovada apenas por constar aqui.

## 2. Baseline documental E0-01

Commit inspecionado: [9639484ccb64648f0ee448f80c7ecc24f8673494](https://github.com/Lecabe-Tech-Company/portus/commit/9639484ccb64648f0ee448f80c7ecc24f8673494).
Leitura remota de arquivos, sem checkout/build/teste. O SHA de blob não equivale ao commit.

| Arquivo | Blob SHA | Observação |
|---|---|---|
| SPEC.md | b387027890f9af42cb66f595c1eb9f08098d3d74 | Versão declarada 0.1.0; inclui RN-14, CU-16, ADR-20, AccountTokenTotal |
| package.json | 19031d9a20c38a7dbaced5e4673d57e1b7ce5ac6 | Node >=24, workspaces, build/typecheck/local:up/down; sem script test na raiz |
| DEPLOY.md | cb36fd84de06125d21b5e4dd90be2c5137595fd7 | Coolify, Compose local, healthchecks e selftest runner |
| packages/core/prisma/schema.prisma | 6a341dfa3ff7aa940cae91604b88bf782f9f7f3f | RestEndpoint, AccessGrantInstallation.allowedTools, CallLog, AccountTokenTotal |
| packages/core/src/crypto.ts | 7e177e2a73a69fb139051c93b776b38b387f9061 | Encrypt/decrypt existentes |
| packages/core/src/rest.ts | 095e3c3f31ba7aa86595cea1cd1cdf0274e4446d | REST, proteção de headers secret, validação de URL; timeout mínimo por hop |
| packages/core/src/net.ts | 66bb808929e6116cb1f3163b7666bf194b4be2fd | assertPublicUrl e resolução DNS |
| apps/mcp/src/hub.ts | e1ed8dd385a55294640e5bd4b4a8f8e834f9de87 | Duas tools, busca semântica, trace, timeout via Promise.race |
| apps/api/src/rest-endpoints/rest-endpoints.service.ts | e030d673cdba394e022255eee954da46c77932fe | CRUD, headers cifrados, teste administrativo chama executor compartilhado |
| apps/api/src/rest-endpoints/rest-endpoints.controller.ts | 4201540251a495c60b1591f867e70d77aee02bcb | GET/POST/PATCH/DELETE e POST :id/test |

Divergências: SPEC e Prisma têm blobs diferentes da proposta original (f8aac03d7db18d24d5e4f4828faaa54432c88721 e 6c0e4954f58c60f32ee6cadf2c08c56847748bf9). Preservar o acumulador de tokens e seu contrato. Busca semântica já observada no hub, não detalhada na seção 8 da SPEC; reconciliar contrato com testes em E0-02, sem mudança funcional silenciosa. ADR-07 reserva allowedTools e mantém escopo por instalação; ADR-15/RN-10 sem quotas; ambos continuam vigentes. SPEC já documenta pendências do sandbox. Não inferir que lacunas foram corrigidas ou que há auditoria completa. Sem script test na raiz/core/api/mcp consultados; outros workspaces e CI ainda precisam ser inventariados.

## 3. Roadmap (todos os itens futuros são propostas)

| Etapa | Prioridade | Dependências | Meta verificável | Requisitos / testes planejados |
|---|---|---|---|---|
| E0 | P0 | — | Baseline reproduzível, 12+ regressões, SPEC e CI | RN-EVO-001–003; T01–04,T59 |
| E1 | P0 | E0 | Egress seguro, DNS/IP efetivo, redirects, deadline, limites e sanitização; zero I/O proibido | RN-EVO-010–013; T05–12 |
| E2 | P0 | E1 | CRUD stored values por usuário, cifra, origem, revisão, FK tenant, delete referenciado 409 | RN-EVO-020–026; T13–20 |
| E3 | P0 | E2 | Referências compiladas por ID, reuso de secret em dois endpoints, variables protegidas, picker, Where Used e cache seguro | RN-EVO-030–035; T21–28,T58 |
| E4 | P0/P1 | E0,E1 | Escopo granular em descoberta e execução, revogação em sessão ativa, deny por lista vazia após migração aprovada | RN-EVO-040–044; T29–32 |
| E5 | P0/P1 | E0,E1,E4 | Auditoria de chamadas/negativas e eventos admin por trace, sem payload, retenção e falha explícita | RN-EVO-050–053; T33–35 |
| E6 | P1 | E4,E5 | Aprovação humana vinculada à revisão/fingerprint, claim único, UNKNOWN quando ambíguo | RN-EVO-060–064; T36–38,T60 |
| E7 | P1 | E1,E4 | JSON Schema formal, import OpenAPI local em draft, cinco métodos, output policy | RN-EVO-070–073; T39–41,T54 |
| E8 | P1 | E2,E4,E7 | Versões publicadas imutáveis, ambiente derivado do grant, sem fallback prod | RN-EVO-080–083; T42–44 |
| E9 | P1 | E4,E5 | Rate limit e concorrência distribuídos; quotas somente após aprovação | RN-EVO-090–093; T45–46 |
| E10 | P1 | E5,E9 | Dedup durável, retries conservadores, deadline único e UNKNOWN | RN-EVO-100–105; T47–49,T60 |
| E11 | P1 | E5,E9,E10 | Métricas sem payload, p50/p95/p99, alertas, runbooks | RN-EVO-110–112; T50–51 |
| E12 | P2 | E6,E8,E10,E11 | DAG REST + MCP com autorização por nó, pausa/retomada, sem código arbitrário | RN-EVO-120–124; T52–54 |
| E13 | P2 (críticos P0) | E3,E8,E11 | Rotação dual-read, restore e decisão KMS/Vault; extensão segura a integrações | RN-EVO-130–133; T55–57 |

IDs futuros são referências à proposta SDD-EVO-001, não requisitos normativos completos. Formalizar cada um antes do código. T59 (migration/rollback) aplica-se quando houver migration; correções críticas não aguardam R5.

### Gates de release
| Release | Gate | Smoke de referência |
|---|---|---|
| R1 | E0–E3 + controles P0 de E4/E5 | CRUD, dois endpoints, scopes, rede, logs sem sentinela |
| R2 | R1 estável + E4–E6 completas | Dois grants e aprovação crítica única |
| R3 | R2 + E7–E8 | Import cinco operações, v1/v2, staging/prod |
| R4 | R3 + E9–E11 | Carga, dedup, retries, alertas |
| R5 | R4 + E12–E13 | Workflow, pausa/retomada, rotação/restore |

Não publicar capacidade com P0 relacionado aberto; antes do gate, manter capacidade nova inacessível quando necessário. Flags não desativam controles essenciais. Rollback não pode reabrir vulnerabilidade nem descartar estado UNKNOWN ou ciphertext incompatível.

### Fila inicial R1 (uma entrega por vez)

| Ticket | Entrega | Dependência mínima |
|---|---|---|
| E0-01 | SPEC/ADRs iniciais, roadmap, aceite | — |
| E0-02 | Baseline/fixtures/CI, 12+ regressões | E0-01 |
| E1-01 | Rede/egress | E0-02 |
| E1-02 | Deadline, limites e sanitização | E1-01 |
| E2-01 | Schema/migration e FK tenant | E1 |
| E2-02 | Core stored-values e crypto | E2-01 |
| E2-03 | CRUD admin e DTOs | E2-02 |
| E3-01 | Compilador/resolver de headers | E2 |
| E3-02 | Variables em mapping protegido | E3-01 |
| E3-03 | DTO/cache/Where Used | E3-02 |
| E3-04 | UI Secrets & Variables e picker | E3-03 |
| E4-01 | Autorização mínima consistente | E0,E1 |
| E5-01 | Logs sanitizados e eventos essenciais | E4-01,E1 |
| E3-05 | E2E, migration e gate R1 | E3-04,E4-01,E5-01 |

A fila é proposta, sujeita a priorização pelo dono e antecipação de P0 confirmado. Só começar o próximo ticket após aceite explícito do atual.

## 4. Decisões pendentes (não ratificadas)

| ID | Proposta a revisar na etapa |
|---|---|
| D01 | Vault por userId, sem workspace (E2) |
| D02 | AST por ID e nome imutável no MVP (E2/E3) |
| D03 | Metadata-only por padrão para destino não confiável, redacted_body após revisão (E1/E3) |
| D04 | HTTPS/origens exatas e bloqueio cross-origin com credencial (E1/E2) |
| D05 | [] = none, null = all explícito; migração legada revisada (E4) |
| D06 | Limites de segurança, quotas opt-in somente aprovadas (E9) |
| D07 | JSON Schema formal, OpenAPI 3.x local; Swagger 2 conforme demanda (E7) |
| D08 | Ambientes dev/staging/prod sem fallback (E8) |
| D09 | Aprovação 10 min, fingerprint/revisão, claim único (E6) |
| D10 | AES v1 no MVP; keyring/KMS conforme risco (E2/E13) |
| D11 | Conector privado futuro, sem bypass SSRF global (E1) |
| D12 | Retenção de eventos proposta 30d; workflow TTL mínimo (E5/E12) |
| D13 | Reusar framework existente ou propor node:test; worker só com ADR (E0-02/E12) |

## 5. Regressões mínimas para E0-02

Resultados esperados, não executados. Registrar verde ou falha conhecida com issue; falha conhecida não equivale a aprovação. Usar fixture HTTP e MCP fake remoto/stdio em ambiente descartável; sem credencial real nem rede externa por padrão.

| ID local | Cenário | Resultado esperado |
|---|---|---|
| B01/T01 | GET com path/query | Segmentos codificados, query mapeada |
| B02/T01 | sourceKey/default e extras legados | Precedência atual registrada e testada |
| B03/T02 | POST válido | Um request, body equivalente |
| B04/T02 | POST inválido pelo schema suportado | Erro antes de request |
| B05/T03 | PUT | Método/body corretos |
| B06/T03 | PATCH | Método/body corretos |
| B07/T03 | DELETE | Método correto |
| B08/T03 | Header secret com casing alternativo | Valor protegido não sobrescrito |
| B09/T04 | PATCH admin sem substituir header protegido | Valor anterior preservado sem revelação |
| B10/T04 | Respostas 4xx e 5xx | Status e comportamento legado registrados |
| B11/T04 | CRUD admin de endpoint | Criar/listar/detalhar/editar/excluir; isolamento por usuário |
| B12/T04 | Teste admin e chamada MCP | Mesmo executor e validação aplicável |
| B13/T04 | Grant sem instalação permitida, chamada direta | Negado, zero I/O no destino |
| B14/T04 | Endpoint desabilitado | Não executa nem aparece como capacidade habilitada |
| B15/T04 | tools/list do hub | Exatamente as duas tools públicas, incluindo descoberta semântica existente |
| B16/T04 | call_mcp_tool e upstream fake | Contrato e trace/resultado observados |
| B17/T59 | Banco vazio e populado | Migrations aplicáveis e dados preservados |
| B18 | Acumulador RN-14 | Total persiste após retenção e não mistura contas |

No E0-02 registrar commit, Node/npm, scripts e dependências, preparar banco e Redis descartáveis, gerar chave de teste local (não commitar), rodar npm ci, generate Prisma se necessário, build/typecheck, fixtures e CI. Usar `npm run local:up`, healthchecks e `npm run local:down` conforme DEPLOY.md; não apontar para produção. Validar os dois contratos MCP, runner selftest quando ambiente permitir e documentar limitações. T05–T60 adicionais da proposta são especificados/testados em suas etapas respectivas. Nenhum benchmark ou SLO foi medido neste ticket.

## 6. Definition of Done e rastreabilidade

O ticket identifica requisitos/CU/ADR, dependências, não escopo, testes e rollback. Antes de modificar código, incorporar requisito e ADR aprovados à SPEC ou documento normativo referenciado. PR em branch dedicada com testes relevantes, build/typecheck, regressões, evidência sanitizada, migration/rollback se aplicável, riscos e limitações. Revisar tenant, escopo antes de I/O, compatibilidade, segredo, timeout e acessibilidade conforme escopo. Sem segredos ou dumps reais.

Estados: Pendente → Em análise → Especificado → Em desenvolvimento → PR aberto → Mergeado → Deploy validado → Aceito. Responsável pelo produto revisa, faz merge, verifica deploy/smoke e confirma aceite. Não usar fechamento automático de issue no merge; fechar após aceite explícito. Para alteração só documental, smoke confirma ausência de regressão e evidência do deploy; execução de suites continua registrada quando disponível, sem fingir execução. Se houver falha de CI/deploy, corrigir na entrega atual antes de avançar.

E0-01 não altera código, migrations, quotas, políticas ou contratos de execução. E0-02 estabelece a baseline executável. A proposta detalhada original permanece referência de planejamento; este arquivo consolida roadmap, gates, decisões e regressões iniciais, não é reprodução integral de todos os pseudocódigos e contratos futuros.
