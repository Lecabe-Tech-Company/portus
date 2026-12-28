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

1. Cria `Company` e `AuditLog`, com as travas do banco: dono único, nome de 1 a 80 caracteres e resultado de auditoria restrito.
2. Cria uma company para cada conta existente.
3. Acrescenta `companyId` (aceita vazio) nas seis tabelas de recursos e preenche com a company do `userId`.
4. Cria o gatilho `User_company`: uma conta nova gera a company na mesma transação. Se a company falha, a conta não é criada.
5. Cria gatilhos `BEFORE INSERT` nas seis tabelas: quando a gravação não informa `companyId`, ele recebe a company do dono. É isso que mantém a versão anterior do Plugway funcionando sobre o banco migrado.

`StoredValue` tem uma trava (`stored_value_guard`) que exige avanço de revisão em qualquer UPDATE. O preenchimento de `companyId` desliga a trava só dentro da transação da migração e a religa antes do commit, para não avançar a revisão nem alterar nenhuma linha antiga.

## Como desfazer

Voltar o aplicativo para a versão anterior. As tabelas, os gatilhos e as colunas novas ficam e são ignorados: a versão anterior grava sem `companyId` e o gatilho preenche. Remover essas estruturas é uma operação destrutiva e só acontece com autorização expressa. Antes de aplicar em produção, fazer cópia de segurança do banco.

## Regras centrais

- `canUse({ userId, company, resource })`: dono permite; qualquer outro caso, entrada inválida ou exceção nega. O ramo de membro entra com a entrega de teams.
- `canManage({ role, action })`: `owner` e `admin` podem `invite_member`, `remove_member`, `manage_teams`, `manage_grants` e `manage_resources`. Só `owner` pode `promote_admin`, `demote_admin`, `remove_admin`, `transfer_ownership` e `rename_company`. Papel ou ação desconhecidos negam.
- A API chama `canManage` em toda rota de gestão e devolve `can` para a tela desenhar só o que é permitido. Recusa de `PATCH /api/company` é igual para quem não é dono, e é registrada em `AuditLog`.

## Provas

| Critério | Teste |
|---|---|
| Migração, chave antiga, linhas antigas idênticas | `tests/company-migration.test.cjs` |
| Conta nova, falha da company, versão anterior, unicidade | `tests/company-signup.test.cjs` |
| Gestão, recusa genérica, auditoria sem credenciais | `tests/company-management.test.cjs` |
| Ramos de `canUse` e `canManage` | `tests/company-permissions.test.cjs` |
| Página Company | `tests/company.browser.py` |

Os testes rodam sobre banco descartável, como em [BASELINE-E0-02](BASELINE-E0-02.md).
