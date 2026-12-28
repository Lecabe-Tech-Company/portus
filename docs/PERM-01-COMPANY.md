# PERM-01 — Company e permissões, entrega 1: company automática

Referências: [SPEC §16](../SPEC.md#perm-01--company-e-permissões-entrega-1-company-automática), RN-COMP-01 a RN-COMP-08 em [SPEC §7](../SPEC.md#7-regras-de-negócio-rn), ADR-22 em [SPEC §14](../SPEC.md#14-registro-de-decisões-adr).

Esta é a primeira de três entregas do sistema de permissões por company e teams. Ela não muda o uso do dia a dia: toda conta passa a ser dona de uma company e os recursos passam a pertencer a ela. As entregas seguintes (pessoas e papéis; teams e uso) constroem sobre esta.

## O que existe depois desta entrega

| Parte | Comportamento |
|---|---|
| Company | Uma por conta (`Company.ownerId` único). Nome inicial "Company de" mais o nome da conta. |
| Recursos | `Installation`, `RestService`, `RestEndpoint`, `SkillPackage`, `StoredValue` e `AccessGrant` têm `companyId`. `Skill` herda do pacote. |
| Dono | Usa tudo, como antes. Chaves de agente antigas seguem valendo, sem troca. |
| Regras centrais | `canUse` (packages/core/src/permissions.ts) e `canManage` (packages/core/src/management.ts). |
| Auditoria | `AuditLog` com quem, ação, alvo, company, resultado e quando. O id da company não tem chave estrangeira: excluir a company não apaga a auditoria. |
| Tela e API | `GET`, `PATCH` e `POST /api/company`; página Company com nome editável só pelo dono. |

Ainda não existem membros, admins, convites, transferência, teams, credenciais por pessoa, cache de permissões nem avisos no app. O papel de admin aparece só como entrada de `canManage`, para as entregas seguintes usarem a mesma regra.

## Migração

`packages/core/prisma/migrations/20261228120000_company/migration.sql` só cria tabelas, gatilhos e colunas novas. Nenhuma coluna existente muda.

0. Bloqueia escrita em `User` até o commit (`LOCK TABLE ... SHARE ROW EXCLUSIVE`), antes de qualquer `ALTER`. A ordem de bloqueio é sempre `User` e depois os recursos, e nenhuma conta nasce entre o preenchimento e os gatilhos.
1. Cria `Company` e `AuditLog`, com as travas do banco: dono único, nome de 1 a 80 caracteres e resultado de auditoria restrito.
2. Cria uma company para cada conta existente.
3. Acrescenta `companyId` (aceita vazio) nas seis tabelas de recursos e preenche com a company do `userId`.
4. Cria o gatilho `User_company`: uma conta nova gera a company na mesma transação. Se a company falha, a conta não é criada.
5. Cria gatilhos `BEFORE INSERT OR UPDATE OF userId, companyId` nas seis tabelas: sem `companyId`, ele recebe a company do dono (é o que mantém a versão anterior funcionando sobre o banco migrado); com um `companyId` que não é o da company do dono, ou com dono sem company, a gravação é recusada (erro 23514).
6. Cria três gatilhos de restrição adiados (o terceiro, `Company_resources_follow_owner`, recusa no commit mudar o dono de uma company cujos recursos não passaram junto para o novo dono): `User_has_company` (conta nova termina a transação com company) e `Company_keeps_owner_company` (apagar a company ou mudar o dono é recusado no commit, salvo quando a conta foi excluída junto).

`StoredValue` tem uma trava (`stored_value_guard`) que exige avanço de revisão em qualquer UPDATE. O preenchimento de `companyId` desliga a trava só dentro da transação da migração e a religa antes do commit, para não avançar a revisão nem alterar nenhuma linha antiga.

## Ordem de publicação

1. O container `plugway-api` sobe e roda `prisma migrate deploy`; a migração espera as gravações em `User` em andamento e bloqueia as tabelas de recursos até o commit.
2. `plugway-mcp` sobe junto, mas o comando da imagem espera `prisma migrate status` indicar o schema em dia antes de iniciar o hub, porque o cliente novo lê `companyId` nas seis tabelas e falharia antes do schema novo. A espera é do próprio hub: uma falha do Redis do `plugway-api` não impede o hub nem o gateway de subir, e a página pública segue independente da saúde da API.
3. O `plugway-web` não depende do schema.

Remover essa ordem (por exemplo, subir só o hub com imagem nova sobre banco antigo) faz o hub falhar até a migração terminar. A versão anterior de cada serviço, sobre o banco já migrado, funciona sem alteração. Instâncias antigas ainda em andamento durante a migração esperam o bloqueio e continuam depois do commit; o comportamento do bloqueio sob carga real é conferido no gate com Postgres real.

## Como desfazer

Voltar o aplicativo para a versão anterior. As tabelas, os gatilhos e as colunas novas ficam e são ignorados: a versão anterior grava sem `companyId` e o gatilho preenche. Remover essas estruturas é uma operação destrutiva e só acontece com autorização expressa. Antes de aplicar em produção, fazer cópia de segurança do banco.

## Regras centrais

- `canUse({ userId, company, resource })`: dono permite; qualquer outro caso, entrada inválida ou exceção nega. O ramo de membro entra com a entrega de teams.
- `canManage({ role, action })`: `owner` e `admin` podem `invite_member`, `remove_member`, `manage_teams`, `manage_grants` e `manage_resources`. Só `owner` pode `promote_admin`, `demote_admin`, `remove_admin`, `transfer_ownership` e `rename_company`. Papel ou ação desconhecidos negam.
- A API chama `canManage` em toda rota de gestão e devolve `can` para a tela desenhar só o que é permitido. Recusa de `PATCH /api/company` é igual para quem não é dono, e é registrada em `AuditLog`. Também são registradas a renomeação e a recusa de uma segunda company (`POST`, 409). Pedidos sem sessão, entrada inválida e contas sem company não têm company de contexto e ficam fora da auditoria nesta entrega.

## Provas

| Critério | Teste |
|---|---|
| Migração, chave antiga, linhas antigas idênticas | `tests/company-migration.test.cjs` |
| Conta nova, falha da company, versão anterior, unicidade, conta sempre com company, recurso sempre na company do dono, auditoria que sobrevive à exclusão | `tests/company-signup.test.cjs` |
| Gestão, recusa genérica, auditoria sem credenciais | `tests/company-management.test.cjs` |
| Ramos de `canUse` e `canManage` | `tests/company-permissions.test.cjs` |
| Página Company | `tests/company.browser.py` |

Os testes rodam sobre banco descartável, como em [BASELINE-E0-02](BASELINE-E0-02.md).
