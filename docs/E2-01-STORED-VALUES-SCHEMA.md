# E2-01 — Secrets & Variables: fundação persistente

Referências: SPEC §16 (RN-EVO-020–026, ADR-EVO-02/03/05), [issue #10](https://github.com/Lecabe-Tech-Company/portus/issues/10), base `5064640aa5c01eee684be4526e70a3be45fa22b9`.

## Modelo

- StoredValue: id, userId, name, kind, description, ciphertext OU value, allowedOrigins, revision, timestamps.
- Namespace único por conta, comum aos dois tipos. Identidade imutável. revision inicia em 1 e avança de um em um; no serviço futuro usar updateMany com userId/id/revision e verificar count=1.
- Secret: somente envelope v1 (estrutura validada no DB, autenticidade AES-GCM no core E2-02). Variable: somente texto não confidencial, inclusive vazio. Não guardar segredos em description, variable ou URL. Não colocar valores em logs.
- allowedOrigins: lista de HTTPS exatas (1–50 para secret, vazia para variable), estrutura básica no DB. O banco não prova que o host é público nem que a URL é canônica; core E2-02 deverá validar com parser e E3 aplicar antes de decifrar/enviar.
- RestEndpointStoredValueRef: dependência deduplicada por (userId, endpointId, storedValueId). Ambas FKs compostas exigem o mesmo userId. A referência ao valor usa NO ACTION DEFERRABLE INITIALLY DEFERRED: o conflito pode aparecer ao commit; tratar no serviço futuro, inclusive corrida com criação de ref. Não apagar vínculo automaticamente ao excluir valor. Exclusão de endpoint e de conta completa por cascata. E3 persistirá AST e referências em transação única.
- Não introduz RLS; futuras consultas do core/CRUD devem sempre filtrar userId derivado da sessão. FK não substitui autorização de leitura.

## Migração e compatibilidade

`20261130040000_stored_values` cria enum, tabelas, índices, CHECKs e trigger em transação SQL. Adiciona índice único composto no RestEndpoint (sem reescrever headers). Nenhum backfill, novo serviço, segredo/env, rota, alteração no executor ou acesso de agente. Dados legados continuam no local original. Nenhuma UI nesta etapa; nem mesmo seed de secret. O exportador de conta existente usa campos explícitos e não consulta StoredValue. Exclusão completa do usuário deve remover os novos dados.

Verificar em CI: prisma generate, build/typecheck, migrate deploy, todos os testes anteriores, 10 testes novos de invariantes de persistência e upgrade populado. Validar também a reexecução da migration sem alterações dos dados. Não executar fixtures contra produção. O teste de envelope utiliza chave aleatória e sentinela sintética, não valida implementação de cifra nova.

## Deploy / aceite

1. Merge apenas com checks verdes. Deploy padrão aplica migration antes de disponibilizar binários.
2. Conferir healthchecks, migration aplicada e endpoints REST/MCP existentes. Não existe tela nova a testar.
3. Se problema no deploy, usar roll-forward. Antes de E2-02/E2-03, tabelas devem permanecer vazias; rollback de binário antigo é compatível com migration aditiva. Não executar DROP nem reset automaticamente. Após criação de dados reais, preservar tabelas e ciphertext, revisão de backup/restore obrigatória.
4. Registrar aceite explícito e então E2-02.

Limitações: não há CRUD, cifra contextual nova, resolução, validação criptográfica de envelope, verificação de origem em uso, referências compiladas, auditoria ou picker. PostgreSQL CHECK não pode impedir um cliente privilegiado de falsificar envelope sintaticamente válido; E2-02 cifra antes de persistir. Deferrability, CHECKs e trigger são SQL customizado (Prisma não os expressa integralmente); preservar em migrations futuras. Evidência executável será o CI, não houve checkout privado com Node 24/Postgres local disponível nesta sessão.
