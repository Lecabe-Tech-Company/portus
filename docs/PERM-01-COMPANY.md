# PERM-01 — Company e permissões, entrega 1: company automática

Referências: [SPEC §16](../SPEC.md#perm-01--company-e-permissões-entrega-1-company-automática), RN-COMP-01 a RN-COMP-08 em [SPEC §7](../SPEC.md#7-regras-de-negócio-rn), ADR-22 em [SPEC §14](../SPEC.md#14-registro-de-decisões-adr).

Esta é a primeira de três entregas do sistema de permissões por company e teams. Ela não muda o uso do dia a dia: toda conta passa a ser dona de uma company e os recursos passam a pertencer a ela. As entregas seguintes (pessoas e papéis; teams e uso) constroem sobre esta.

## O que existe depois desta entrega

| Parte | Comportamento |
|---|---|
| Company | Uma por conta (`Company.ownerId` único). Nome inicial "Company de" mais o nome da conta. |
| Recursos | `Installation`, `RestService`, `RestEndpoint`, `RestApiDefinition`, `SkillPackage`, `StoredValue` e `AccessGrant` têm `companyId` (os sete vínculos, cada um com chave composta para a company do dono). `Skill` herda do pacote. |
| Dono | Usa tudo, como antes. Chaves de agente antigas seguem valendo, sem troca. |
| Regras centrais | `canUse` (packages/core/src/permissions.ts) e `canManage` (packages/core/src/management.ts). |
| Auditoria | `AuditLog` com quem, ação, alvo, company, resultado e quando. O id da company não tem chave estrangeira: excluir a company não apaga a auditoria. |
| Tela e API | `GET`, `PATCH` e `POST /api/company`; página Company com nome editável só pelo dono. |

Ainda não existem membros, admins, convites, transferência, teams, credenciais por pessoa, cache de permissões nem avisos no app. O papel de admin aparece só como entrada de `canManage`, para as entregas seguintes usarem a mesma regra.

## Migração

`packages/core/prisma/migrations/20261228120000_company/migration.sql` só cria tabelas, gatilhos e colunas novas. Nenhuma coluna existente muda.

0. Toma os bloqueios sem esperar (`LOCK TABLE ... NOWAIT`): `User` em `EXCLUSIVE` e as sete tabelas de recursos em `ACCESS EXCLUSIVE`, tudo de uma vez. `User` usa `EXCLUSIVE` porque só ele conflita com o `SELECT ... FOR UPDATE` na conta que a fila de pacotes de skills mantém aberto; a migração espera essa transação terminar em vez de abortá-la. Se alguma estiver ocupada, solta o que tomou e tenta de novo a cada 50 ms, por até 120 segundos. Nenhuma conta nasce entre o preenchimento e os gatilhos.
1. Cria `Company` e `AuditLog`, com as travas do banco: dono único, nome de 1 a 80 caracteres e resultado de auditoria restrito.
2. Cria uma company para cada conta existente.
3. Acrescenta `companyId` (aceita vazio) nas sete tabelas de recursos (`Installation`, `AccessGrant`, `RestService`, `RestEndpoint`, `StoredValue`, `SkillPackage` e `RestApiDefinition`) e preenche com a company do `userId`.
4. Cria o gatilho `User_company`: uma conta nova gera a company na mesma transação. Se a company falha, a conta não é criada.
5. Cria em cada tabela de recursos uma chave estrangeira composta `(userId, companyId)` para `Company(ownerId, id)`, com exclusão em cascata. Por ela o banco recusa um `companyId` que não é o da company do dono, ao gravar, ao mudar o dono ou a company e ao mudar o dono da company, sem gatilho nem trava extra. Cria também gatilhos `BEFORE INSERT OR UPDATE OF userId, companyId` que só preenchem o `companyId` vazio com a company do dono (é o que mantém a versão anterior funcionando sobre o banco migrado; dono sem company recusa a gravação, erro 23514) e gatilhos `AFTER` chamados `A_lock_owner` que travam a conta (`FOR KEY SHARE`) depois da checagem dos índices únicos e antes das chaves estrangeiras (o nome vem antes de `RI_ConstraintTrigger_*`), a mesma ordem da exclusão de conta (conta e depois a company em cascata). Travar a conta antes dos índices únicos a deixaria presa enquanto o INSERT espera a exclusão que apagou a instalação do mesmo `slug`.
6. Cria dois gatilhos de restrição adiados: `User_has_company` (conta nova termina a transação com company) e `Company_keeps_owner_company` (apagar a company ou mudar o dono é recusado no commit, salvo quando a conta foi excluída junto).

`StoredValue` tem uma trava (`stored_value_guard`) que exige avanço de revisão em qualquer UPDATE. O preenchimento de `companyId` desliga a trava só dentro da transação da migração e a religa antes do commit, para não avançar a revisão nem alterar nenhuma linha antiga.

## Ordem de publicação

1. O container `plugway-api` sobe e roda `prisma migrate deploy`. A migração não espera por nenhum bloqueio, então não fecha ciclo com transações antigas em andamento (a exclusão de conta toma `Installation` e depois `User`; a exclusão de serviço, `RestEndpoint` e depois `RestService`; a fila de pacotes de skills trava a conta e depois lê `SkillPackage`): elas terminam sozinhas, a migração entra quando as tabelas ficam livres e as gravações que chegam depois esperam o commit.
2. `plugway-mcp` sobe junto, mas o próprio hub (`apps/mcp/src/main.ts`) só abre a porta depois de ler a tabela `Company`, repetindo a leitura a cada 3 segundos e avisando no log (`Aguardando o schema do banco`), porque o cliente novo lê `companyId` e falharia antes do schema novo. Como a espera só exige o que esta versão usa, voltar para ela sobre um banco mais novo não fica preso. A espera não depende do comando da imagem nem de `prisma migrate status`: uma falha do Redis do `plugway-api` não impede o hub nem o gateway de subir, e a página pública segue independente da saúde da API.
3. O `plugway-web` não depende do schema.

Remover essa ordem (por exemplo, subir só o hub com imagem nova sobre banco antigo) não derruba o hub: ele espera, sem abrir a porta, até a migração terminar. `tests/hub-startup.test.cjs` prova isso com o processo local do hub, não com a imagem nem com o gateway. A versão anterior de cada serviço, sobre o banco já migrado, funciona sem alteração. Se passarem 120 segundos sem as tabelas ficarem livres (transação antiga aberta demais), a migração falha inteira, sem deixar nada pela metade: depois de encerrar a transação antiga, rodar, a partir de `/repo/apps/api` no container da API, `npx prisma migrate resolve --schema ../../packages/core/prisma/schema.prisma --rolled-back 20261228120000_company` e repetir o deploy. O ensaio com conexões independentes está em `tests/company-cutover.test.cjs` (Postgres real).

## Como desfazer

Voltar o aplicativo para a versão anterior; a mesma chave de agente continua funcionando nela sobre o banco migrado (`tests/company-migration.test.cjs`, que roda a versão anterior real antes e depois da migração). As tabelas, os gatilhos e as colunas novas ficam e são ignorados: a versão anterior grava sem `companyId` e o gatilho preenche. Remover essas estruturas é uma operação destrutiva e só acontece com autorização expressa. Antes de aplicar em produção, fazer cópia de segurança do banco.

## Regras centrais

- `canUse({ userId, company, resource })`: dono permite; qualquer outro caso, entrada inválida ou exceção nega. O ramo de membro entra com a entrega de teams.
- `canManage({ role, action })`: `owner` e `admin` podem `invite_member`, `remove_member`, `manage_teams`, `manage_grants` e `manage_resources`. Só `owner` pode `promote_admin`, `demote_admin`, `remove_admin`, `transfer_ownership` e `rename_company`. Papel ou ação desconhecidos negam.
- A API chama `canManage` em toda rota de gestão e devolve `can` para a tela desenhar só o que é permitido. Recusa de `PATCH /api/company` é igual para quem não é dono, e é registrada em `AuditLog`. Também são registradas a renomeação e a recusa de uma segunda company (`POST`, 409). Pedidos sem sessão, entrada inválida e contas sem company não têm company de contexto e ficam fora da auditoria nesta entrega.

## Provas

| Critério | Teste |
|---|---|
| Migração, linhas antigas idênticas, a mesma chave na versão anterior e na nova, e a volta à versão anterior sobre o banco migrado | `tests/company-migration.test.cjs` |
| Troca com escritas antigas em andamento, inclusive a fila de skills (sem deadlock), troca de dono concorrente com recurso novo, e gravar recurso ou renomear a company junto com excluir a conta | `tests/company-cutover.test.cjs` (Postgres real) |
| O hub espera o schema e atende depois da migração | `tests/hub-startup.test.cjs` (a imagem e o gateway ficam fora: não há Docker no teste) |
| Conta nova, falha da company, versão anterior, unicidade, conta sempre com company, recurso sempre na company do dono, auditoria que sobrevive à exclusão | `tests/company-signup.test.cjs` |
| Gestão, recusa genérica, auditoria sem credenciais | `tests/company-management.test.cjs` |
| Ramos de `canUse` e `canManage` | `tests/company-permissions.test.cjs` |
| Página Company | `tests/company.browser.py` |

Os testes rodam sobre banco descartável, como em [BASELINE-E0-02](BASELINE-E0-02.md).
