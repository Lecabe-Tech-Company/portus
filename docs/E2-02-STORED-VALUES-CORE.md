# E2-02 — Core de Secrets & Variables

Referências: SPEC §16, RN-EVO-020–026, complemento ADR-EVO-03, [issue #13](https://github.com/Lecabe-Tech-Company/portus/issues/13). Base `8db6b0b01f84e89f66fad3c6bdbd02e3bc831c2f`.

## Contrato interno

`@plugway/core` exporta createStoredValue, listStoredValues, getStoredValue, updateStoredValue, removeStoredValue, tipos de entrada/metadata e StoredValueError. Chamador confiável passa userId separadamente; nunca aceitar userId do payload HTTP ou argumento do agente. DTO explícito: id, name, kind, description, allowedOrigins, revision, createdAt, updatedAt, valueSet; value somente para variable (não confidencial). Não há retorno de ciphertext/secret em gerenciamento. Sem listagem global. Não colocar segredos em nome, descrição ou variables. CRUD HTTP será E2-03.

- Create: name ASCII uppercase, tipo secret/variable, value obrigatório, description opcional, allowedOrigins obrigatórias para secret, vazias para variable. Limite 8192 bytes; secret não vazio, sem controles de header. Descrição até 500 caracteres. Campos extras rejeitados.
- Update: revision obrigatória, descrição/valor/origens opcionais; pelo menos uma alteração. Nome/tipo não mudam. Omitir value preserva envelope. CAS por userId/id/revision, retorno metadata transacional. Uma atualização concorrente vence; outra recebe conflito.
- Remove: revision obrigatória, tenant, precheck de refs e FK diferida no commit. Sem unlink silencioso. Erro estável em corrida de referência; sem raw Prisma.
- Resolve interno (módulo stored-values.ts; não exportado no facade): tenant/id/kind e destino HTTPS para secret, opcional sinal de cancelamento. Verifica origem exata e DNS completo antes de decifrar. Devolve value/revision e destino validado apenas a código interno. Chamador E3 deve usar referências compiladas/autorizadas e pinning; nunca aceitar uma referência ou URL arbitrária do agente. Sem cache de plaintext; próxima resolução lê revisão atual, chamada em voo pode usar snapshot anterior.

## Criptografia e origem

AES-256-GCM com chave ENCRYPTION_KEY existente. Envelope v1.iv.tag.ciphertext base64url; AAD JSON UTF-8 ["plugway:stored-value:v1",userId,id,name,"secret"]. IV aleatório por gravação. Não tentar decifrar como envelope legado sem AAD. Funções legadas intactas. Contexto não autentica a allowlist/metadados; banco e operações autorizadas permanecem fronteira de confiança. Rotação de secret troca envelope/revision, sem trocar ID ou referências. Rotação da chave mestra não incluída.

Origens HTTPS sem path (slash raiz opcional), query, fragmento, wildcard, userinfo, host interno/especial ou porta inválida. Canonicaliza hostname/porta por WHATWG, rejeita duplicatas, 1–50 origens; DNS validado no cadastro/alteração e a cada resolução, 5s, sem bypass de IP privado para stored values. DNS do SO pode continuar em background após timeout; resultado não é usado. Não envia HTTP nesta etapa. DNS autorizado em cadastro não autoriza socket futuro: E3 usa egress pinado e revalidação antes do envio.

## Códigos para E2-03

| Código | Mapeamento HTTP proposto |
|---|---|
| STORED_VALUE_INVALID / STORED_VALUE_ORIGIN_INVALID | 400 |
| STORED_VALUE_NOT_FOUND | 404 |
| STORED_VALUE_NAME_CONFLICT / STORED_VALUE_REVISION_CONFLICT / STORED_VALUE_IN_USE | 409 |
| STORED_VALUE_UNAVAILABLE | 503 |
| STORED_VALUE_ORIGIN_DENIED / STORED_VALUE_TYPE_MISMATCH | Internos ao executor, mapear sem revelar detalhes |

## Evidência e deploy

11 testes adicionais com PostgreSQL descartável, chave aleatória, DNS sintético (nenhum socket público). Testam CRUD e DTO, tenant, validação, AAD e transplante, origem/DNS misto, rotação e referência, CAS, delete e cancelamento. Reexecutar E0–E2-01 no CI. Sem migration, dependência, rota, UI, tool ou execução REST nova. Deploy não cria valores reais automaticamente. Verificar healthchecks e comportamento legado; o core só será consumido por produção após E2-03/E3. Sem teste local completo nesta sessão; resultado do CI é evidência. Auditoria, export de metadados, Where Used, compilador, política de resolução no executor, proteção de variáveis, keyring/KMS permanecem nas etapas respectivas.
