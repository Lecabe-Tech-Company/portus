# E1-01 — Hardening de rede REST

Referências: [SPEC §16](../SPEC.md#16-processo-sdd-e-evolução), [SDD-EVO-001](SDD-EVO-001.md), [issue #6](https://github.com/Lecabe-Tech-Company/portus/issues/6). Base: `6c2f8fbb27bf9897696d58515d479cf4b40bfa58`.

## Comportamento e compatibilidade

- HTTP público sem credenciais continua permitido. HTTPS é obrigatório para qualquer header marcado secret ou de nome sensível conhecido, inclusive o fornecido pelo agente; apenas a fixture de loopback explicitamente habilitada está dispensada.
- URLs com userinfo, fragmento (inclusive vazio), barras invertidas, authority dinâmica ou caracteres de controle são recusadas. IPs internos, especiais e respostas DNS mistas são bloqueados. A classificação é conservadora; destinos especiais publicamente roteáveis também podem ser recusados.
- A conexão REST é direta ao IP selecionado do conjunto autorizado. Host e SNI são da URL original; certificado é verificado contra hostname original; nenhuma segunda resolução, retry implícito ou pool/proxy configurado pelo app. Cada hop revalida DNS/IP. Respostas gzip, deflate e brotli são suportadas; outras codificações não anunciadas retornam erro. O limite de resposta existente continua aplicado ao conteúdo descomprimido.
- Redirects apenas mesma origem, até cinco. Não há transferência de headers/body para outra origem. Migre endpoints cross-origin para a URL final estável e revisada; não confie em redirecionamento de login, CDN ou HTTP→HTTPS. Mantenha os headers protegidos configurados. Duplicatas case-insensitive agora são rejeitadas no CRUD e na execução; nomes sensíveis também não podem sobrescrever configuração. Proxy-Authorization e hop-by-hop não são encaminhados.
- `ALLOW_PRIVATE_UPSTREAMS=1` só é permitido com NODE_ENV=development ou NODE_ENV=test e PLUGWAY_TEST_DISPOSABLE=1, e libera exclusivamente loopback. Não definir no Coolify. Em produção, falha no startup. Não usar como workaround de rede corporativa.

## Validação

`npm test` inclui testes T05–T10 de URLs, IPs, DNS misto, pinning com resolver simulado e socket observado, cross-origin (com e sem header customizado), zero hits no destino bloqueado, redirects locais e limite, HTTPS obrigatório, falha de startup, headers duplicados, gzip e TLS (certificado sintético com CA adicionada apenas ao processo filho, validação de hostname e SNI). Reexecuta E0-02. OpenSSL é necessário para fixture TLS; já presente no runner Ubuntu do CI. Testes não usam rede pública. Não confundir resultado de unit/integration com auditoria de infraestrutura.

## Deploy e rollback

Sem migration ou variável obrigatória nova. Antes do deploy, revisar endpoints HTTP que usam secrets e redirects cross-origin; corrigir configurações para HTTPS/URL final, sem expor valores. Após merge, conferir healthchecks de API/MCP; smoke de GET público sem credencial e HTTPS autorizado em fixture controlada, teste admin/MCP, tentativa de destino proibido sem request. Não testar usando segredos reais nas evidências. Se regressão bloquear uso legítimo, corrigir via roll-forward; não reintroduzir DNS check sem pin nem redirect inseguro. Suspender a capacidade afetada até correção se necessário.

## Limites

E1-01 aplica pinning ao REST compartilhado. A validação de URL/IP comum fortalece chamadas MCP remotas, mas SDK HTTP/SSE/OAuth e runner têm outros transportes: ainda precisam de revisão de pinning, redirects e egress, sem alegar proteção integral do gateway. Prazo absoluto (inclusive DNS/body), erros sanitizados e limites de payload são E1-02. Não há firewall de egress novo. O teste de rebind usa DNS simulado e loopback observado; não é prova de configuração de rede do host Coolify. Nenhuma alteração de código foi executada localmente neste ambiente; CI é evidência de execução.
