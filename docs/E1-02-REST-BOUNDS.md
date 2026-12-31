# E1-02 — Deadline, limites e sanitização REST

Referência: [SPEC §16](../SPEC.md#16-processo-sdd-e-evolução), [issue #8](https://github.com/Lecabe-Tech-Company/portus/issues/8), ADR-EVO-17. Base `1eca12bfa0eb31a0ca49c577ff243014275ffc0c`.

## Mudanças de contrato

| Situação | Comportamento |
|---|---|
| 2xx sem credencial | Body legado dentro de limites |
| 2xx com header protegido/sensível | Default metadata_only: body=null, redacted=true, URL reduzida à origem, contentType=null |
| 2xx com opt-in redacted_body | Corpo somente se não detectar valores sensíveis conhecidos; suprime corpo inteiro em caso de detecção |
| HTTP não-2xx | Status preservado, ok=false, body=null, code=UPSTREAM_HTTP_ERROR |
| Resposta acima de 2 MiB (descomprimida) | body=null, truncated=true, ok=false, code=REST_RESPONSE_LIMIT |
| Timeout após possível envio de mutação | REST_TIMEOUT, outcomeUnknown=true; não repetir automaticamente |
| Falhas de rede/validação/política | Código e mensagem estáveis; sem mensagem bruta, URL, headers ou stack do upstream |

Deadline 1–60s único desde preparação até leitura do body, sem mínimo renovado a cada hop. O hub passa sinal de cancelamento ao executor builtin. DNS do SO não é cancelável de forma confiável: a espera é abortável e nenhum socket é iniciado após o deadline. CPU síncrona não é preemptiva; checagem antes de novo I/O e depois de processamento. Regex hostil e validação formal pertencem a E7.

Entrada: corpo 1 MiB, 30 headers configurados/adicionais (excluindo defaults), 8192 bytes por valor, 50 parâmetros incluindo arrays/URL final, URL 8192 bytes, schema 64 KiB, profundidade 32 e teto de nós 150 mil. Parser administrativo existente pode rejeitar antes (256 KiB). Limites não equivalem a rate limiting. Nenhum retry incluído.

## Administração

> Desde 31/12/2026, endpoint novo nasce com `redacted_body` (ajuste da ADR-EVO-17), e a opção na tela se chama **Sanitizar a resposta**: desligada, o agente recebe o corpo. Fica no painel do endpoint, na tela dele e em Editar → Geral. O texto abaixo descreve a entrega original.
>
> Na mesma data, áudio, imagem e outros arquivos de até 25 MiB passaram a chegar ao agente por link temporário (`packages/core/src/response-files.ts` e `apps/mcp/src/temporary-files.ts`). Regras em RN-EVO-012.

Migration aditiva `20261130033000_rest_response_policy` adiciona enum e coluna com default metadata_only. Não altera ciphertext nem exige novos secrets/env. Na tela **Endpoints REST → Editar**, a opção **Permitir corpo de sucesso sanitizado** é opt-in para API confiável. Ao mudar URL na UI, opção é desmarcada; na API, mudança de URL sem política explícita também restaura metadata_only. O agente não pode alterar essa política. A exportação administrativa inclui política e mantém headers mascarados. Nomes sensíveis são mascarados mesmo se flag antiga for falsa.

**Atenção:** endpoints legados autenticados que dependem do body precisarão de opt-in pelo proprietário após revisão. Não habilitar indiscriminadamente. Mesmo em redacted_body, transformações arbitrárias, fragmentação ou dados desconhecidos podem escapar; metadata_only é a escolha segura para destino não confiável. Não há garantia DLP.

## Evidências e deploy

CI executa regressões E0/E1-01, 9 testes T11/T12 do executor e 1 caso admin/MCP/CallLog, além de migration vazia e atualização de schema populado com endpoint legado. Fixtures locais; sentinelas sintéticas. Revisar resultado real do workflow antes do merge. Teste manual pós-deploy:
1. Verificar healthchecks e aplicação da migration antes de MCP novo.
2. Testar endpoint público existente com dados não sensíveis.
3. Testar endpoint HTTPS autorizado com credencial sintética e política padrão, depois opt-in em destino controlado; conferir body, status e trace.
4. Testar falha/timeout sem mutação real; verificar log de chamada MCP pelo trace e log técnico administrativo pelo trace.
5. Se resposta autenticada for necessária, revisar destino antes de habilitar opt-in.

Rolling deploy: binários novos precisam da coluna; iniciar API/migrate antes de MCP novo. Não voltar a binário que devolve credenciais ou ignora política; corrigir via roll-forward ou suspender capacidade afetada. Backup/restore conforme DEPLOY.md.

## Limites conhecidos

Sem auditoria durável admin (E5), controle de resposta de upstream MCP externo, sandbox runner, proteção contra todas as formas de exfiltração, autorização granular ou retry. Logs administrativos técnicos só registram trace e código de falha. Dados administrativos que o próprio usuário insere em nome/descrição/schema/URL não devem conter segredos; revisão de discovery/cache de referências E3. O timeout não desfaz efeitos remotos. Execução local completa não disponível nesta sessão; CI fornece evidência.
