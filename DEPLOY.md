# Deploy — Plugway no Coolify

> Fonte da verdade: [SPEC.md](./SPEC.md) §10. Passo a passo detalhado: [docs/COOLIFY.md](./docs/COOLIFY.md).

## Arquitetura

Três resources no Coolify:

| Resource | Tipo | Observação |
|----------|------|------------|
| **plugway** | Docker Compose (este repo, `docker-compose.yml`) | gateway, plugway-web, plugway-api, plugway-mcp, plugway-runner |
| **plugway-postgres** | PostgreSQL 17 | banco |
| **plugway-redis** | Redis 7 | filas e cache |

```
Traefik (TLS) ─▶ gateway :80 (Caddy)
                   ├─ /api, /api/*  ─▶ plugway-api :3001 ─▶ Postgres, Redis
                   ├─ /mcp, /mcp/*  ─▶ plugway-mcp :3002 ─▶ plugway-runner :3003 (rede `sandbox`)
                   └─ resto         ─▶ plugway-web :3000
```

Um único `Dockerfile` na raiz; cada serviço do compose escolhe seu `target`.

### Distribuições de skills

A API grava os ZIPs no volume persistente `skill-artifacts`, em `/var/lib/plugway/skills`. O MCP monta o mesmo volume em modo somente leitura para entregar arquivos de revisões já publicadas. Preserve o volume ao atualizar e monte-o em todas as réplicas de API e MCP. Fora do Compose, configure `SKILL_ARTIFACT_DIR` nos dois serviços apontando para o mesmo acervo. O usuário `node` precisa de escrita na API e leitura no MCP.

Para backup consistente, primeiro conclua um snapshot consistente do Postgres, depois copie o volume privado. Os ZIPs endereçados por hash são gravados antes da transação que registra a revisão e permanecem imutáveis. Um backup do volume posterior ao snapshot inclui os arquivos referenciados por ele. Guarde o par e as permissões do diretório. Na restauração, com a API parada, restaure o banco e o volume desse par. Confira os hashes SHA-256 dos ZIPs contra os manifestos das revisões antes de voltar a servir downloads. A API retoma importações interrompidas ao vencer a concessão do worker. Os tickets no Redis expiram após cinco minutos e podem ser reemitidos via MCP.

Trate o caminho dos pedidos a `/api/skills/download/*` como segredo nos logs do proxy externo e do balanceador. Mantenha o access log desativado nessa rota ou oculte o segmento do ticket antes da gravação. O armazenamento cresce com as revisões e arquivos compartilhados: monitore espaço do volume e inclua revisões antigas usadas em rollback nos backups.

Uma transação interrompida após a gravação do ZIP, ou a exclusão de uma conta, pode deixar um arquivo sem referência. Para limpar órfãos, pare as réplicas da API, conclua o backup e compare os ZIPs do volume com os nomes em `manifest.artifacts[].filename` de **todas** as linhas de `SkillRevision`. Remova apenas arquivos ausentes desse conjunto. As pastas `import-<UUID>` podem ser limpas enquanto os workers estão parados. Os registros terminais de `SkillImportJob` ficam no banco e podem ser arquivados separadamente conforme a política de retenção da instalação.

## Checklist do primeiro deploy

O host precisa ser x86-64: o filtro de operações não compila em ARM64, e os pacotes seriam recusados. Também precisa do módulo `tun`. Confira os dois antes do deploy: `uname -m` responde `x86_64`, e `ls -l /dev/net/tun` mostra o arquivo. Se ele não existir, rode `sudo modprobe tun` e inclua `tun` em `/etc/modules-load.d/`. Sem o módulo, o runner continua respondendo, mas recusa os conectores de pacote.

1. **DNS**: registro `A` (ou `CNAME`) de `plugway.lecabe.com.br` para o servidor do Coolify.
2. **Postgres**: criar resource PostgreSQL. Anotar a *Postgres URL (internal)*.
3. **Redis**: criar resource Redis. Anotar a *Redis URL (internal)*.
4. **App**: novo resource → *Docker Compose* → repositório `plugway`, branch `main`, compose file `docker-compose.yml`.
5. **Rede**: no resource App, ativar **Connect to Predefined Network**. Sem isso a api não alcança Postgres/Redis pelos hostnames internos. Os serviços internos usam o prefixo `plugway-` (`plugway-web`, `plugway-api`, `plugway-mcp`, `plugway-runner`) para evitar colisão de DNS com outros stacks na mesma rede do Coolify.
6. **Domínio**: definir `https://plugway.lecabe.com.br` **somente** no serviço `gateway`. Os outros serviços ficam sem domínio.
7. **Variáveis** (resource App → Environment Variables), ver `.env.example`:
   - `DATABASE_URL` = URL interna do passo 2
   - `REDIS_URL` = URL interna do passo 3
   - `APP_URL` = `https://plugway.lecabe.com.br`
   - `RUNNER_SHARED_SECRET` = `openssl rand -hex 32`
   - `ENCRYPTION_KEY` = `openssl rand -base64 32` — cifra segredos dos MCPs e tokens OAuth. **Perder ou trocar esta chave invalida todos os segredos salvos.**
   - `ADMIN_EMAILS` = emails que viram admin ao se cadastrar (separados por vírgula). Admin precisa ativar MFA para abrir o painel.
   - `RESEND_API_KEY` e `MAIL_FROM` — confirmação de email e reset de senha. Sem a chave, os links saem só no log da api.
   - `RUNNER_DENY_EXTRA` = `<IP público do servidor>/32` — sem isso, os jails alcançam o painel do Coolify (:8000), SSH e portas publicadas do host. Até 23 faixas IPv4 e 26 IPv6; acima disso, os pacotes são recusados ([detalhes](docs/ENV.md#runner_deny_extra))
   - limites opcionais do contêiner: `RUNNER_MEM_LIMIT` (padrão `4g`), `RUNNER_CPUS` (`2`)
   - limites por processo: `RUNNER_JAIL_MEM_MB` (`512` MiB, sem swap), `RUNNER_JAIL_PIDS` (`128`), `RUNNER_JAIL_CPU_MS` (`500` ms de CPU por segundo). Use inteiros positivos.
8. **Deploy**.
9. **Verificar**:
   - `https://plugway.lecabe.com.br/` → página do Plugway
   - `https://plugway.lecabe.com.br/api/health` → `checks.postgres.ok` e `checks.redis.ok` = `true`
   - `https://plugway.lecabe.com.br/mcp/health` → `checks.runner.ok` e `checks.redis.ok` = `true`. Para liberar conectores de pacote, confira também `sandbox.ok = true`.
10. **Teste do sandbox (obrigatório)**: no Coolify, abrir o terminal do container `plugway-runner` e rodar:

    ```sh
    node dist/selftest.js
    ```

    O `selftest` só passa com código de saída 0 (confira com `echo $?` logo depois) e `N/N verificações passaram` na última linha. Com `FAIL`, outro código ou sem esse resumo, ele não passou: bloqueie a fase 4 e siga [este procedimento](#privilégios-do-runner). `SKIP` não é aprovação: o alvo não foi verificado, porque nem o runner o alcança.
    Para testar também os IPs internos do Coolify, passe-os explicitamente. Use `SELFTEST_REQUIRE`, no mesmo formato, para os que precisam responder ao runner: sem resposta, eles saem como `FAIL`.

    ```sh
    SELFTEST_DENY="<ip-postgres>:5432,<ip-redis>:6379,<ip-api>:3001,<ip-publico-host>:8000,<ip-publico-host>:22,169.254.169.254:80" node dist/selftest.js
    ```

## OAuth de MCPs de terceiros

Para provedores sem Dynamic Client Registration, crie um app OAuth no provedor com a URL de callback:

```
https://plugway.lecabe.com.br/api/oauth/upstream/callback
```

Depois cadastre client ID/secret em Admin → Templates → **App OAuth** (vale para todos os usuários do template). Usuários também podem usar o próprio app na tela da instalação.

## Privilégios do runner

O serviço `runner` é o único com privilégio extra:

```yaml
cap_drop: [ALL]
cap_add: [SYS_ADMIN, NET_ADMIN, SETUID, SETGID, CHOWN, MKNOD]
device_cgroup_rules: ["c 10:200 rwm"]
init: true
security_opt: [seccomp=unconfined, apparmor=unconfined, systempaths=unconfined]
```

| Privilégio | Para que serve | Sem ele |
|---|---|---|
| `SYS_ADMIN` | O entrypoint remonta `/sys/fs/cgroup` com escrita para delegar os limites por processo e prepara a escrita em `/proc/sys/net`, usada para desligar o IPv6 de cada processo. O runner o mantém porque hosts Ubuntu com `kernel.apparmor_restrict_unprivileged_userns=1` restringem os namespaces criados sem ele | Sem limites; pacotes recusados |
| `NET_ADMIN` | O entrypoint aplica o firewall, e o runner o confere antes de cada chamada | Sem firewall; pacotes recusados |
| `SETUID`, `SETGID` | O nsjail associa o processo ao uid e ao gid da instalação, e o `pasta` assume esse gid | Nenhum pacote inicia |
| `CHOWN` | O runner entrega a pasta de cada instalação ao uid dela | Nenhum pacote inicia |
| `MKNOD` | O entrypoint cria `/dev/net/tun`, usado pelo `pasta` de cada processo | Sem rede própria; pacotes recusados |
| `seccomp` liberado | O nsjail monta a raiz do processo e troca para ela | Nenhum pacote inicia |
| `c 10:200` | Hipótese: libera o acesso a `/dev/net/tun` onde o Docker não o permite por padrão | Não comprovado: a sonda passou sem a regra no Docker local (SPEC §15) |
| `apparmor` e `systempaths` liberados | Hipótese: o nsjail cria namespaces e monta o `/proc` do processo | Não comprovado: a sonda passou sem `systempaths` no Docker local, e `apparmor` não foi testado (SPEC §15) |

As demais capabilities ficam fora, inclusive `DAC_OVERRIDE`: o runner não lê nem apaga o conteúdo das pastas de instalação. Os processos dos pacotes não recebem nenhum desses privilégios e têm um filtro de operações próprio (SPEC §9.1).

- **Se o `selftest` não passar:** ele só informa o resultado, sem recusar os conectores de pacote. Guarde a saída. No Coolify, desligue **Auto Deploy** em *Advanced*, cancele um deploy em andamento e não use Deploy, Redeploy nem Restart no resource `plugway`: todos iniciam o runner de novo. No servidor, rode `docker ps --filter label=com.docker.compose.service=plugway-runner --format '{{.ID}} {{.Names}} {{.Label "com.docker.compose.project"}}'`. Escolha o contêiner cujo projeto é o identificador do resource, o trecho depois de `application/` no endereço da página dele no Coolify, e pare-o com `docker stop <id>`. Confirme que `/mcp/health` responde 503 com `checks.runner.ok = false`.
- **Para religar o runner:** repita o `selftest` com a correção em uma cópia descartável, com dados fictícios e em um host com o mesmo sistema e as mesmas proteções, nunca no runner de produção. Só faça o novo deploy e reative o **Auto Deploy** depois que ele passar lá. Se o host não suportar a proteção, mantenha o runner parado, compare as alternativas da SPEC §15 e registre a decisão em §14. Não use `privileged: true` nem desligue `kernel.apparmor_restrict_unprivileged_userns`, que protege o servidor inteiro.

## Problemas comuns

- **Gateway devolve 502 ou a api não resolve hosts**: verificar primeiro se *Connect to Predefined Network* mudou a resolução dos nomes `plugway-api`, `plugway-web`, `plugway-mcp` e `plugway-runner` entre os serviços do compose (ou se há containers órfãos com nomes antigos).
- **Runner aparece em outras redes**: o Coolify pode anexar a própria rede a todos os serviços, desfazendo a separação `edge`/`sandbox`. O firewall por uid e gid continua valendo; confirmar com o `selftest`.
- **`sandbox.ok = false` e runner respondendo**: em produção, o runner recusa pacotes sem proteção confirmada, mas o restante do site continua atendendo. Veja os logs de inicialização do runner, confirme firewall IPv4/IPv6, módulo `tun`, cgroup v2 delegável, valores dos três limites e permissões do nsjail. A conferência do processo em uso também precisa de `/proc/<pid>/task/<tid>/children` (`CONFIG_PROC_CHILDREN` no kernel). A sonda inicial tenta quatro vezes, em cerca de meio minuto, e registra o motivo de cada falha. `o IPv6 da interface não foi confirmado como desligado` também aparece em um host iniciado com `ipv6.disable=1`: retire essa opção do kernel e, se quiser o host sem IPv6, use `net.ipv6.conf.all.disable_ipv6=1`. Se todas falharem, reinicie o runner após corrigir a causa. Se a sonda passou, o runner atualiza a disponibilidade em segundo plano, sem executar uma nova sonda por consulta de saúde.

## Desenvolvimento local

```sh
cp .env.example .env   # ajustar: DATABASE_URL/REDIS_URL locais e RUNNER_SHARED_SECRET
npm run local:up       # sobe tudo + Postgres + Redis; gateway em http://localhost:8080
docker compose -f docker-compose.yml -f docker-compose.local.yml exec plugway-runner node dist/selftest.js
npm run local:down
```

Para o local, o `.env` usa:

```
DATABASE_URL=postgresql://plugway:plugway@postgres:5432/plugway
REDIS_URL=redis://redis:6379
RUNNER_SHARED_SECRET=local-dev-secret
```

## Notas

- `npm ci` funciona: o contexto de build é a raiz, onde está o `package-lock.json`.
- npm 12 bloqueia install scripts fora de `allowScripts` (raiz do `package.json`). Ao atualizar `prisma`, `@prisma/*` ou `argon2`, rodar `npm install-scripts approve <pkg>`.
- Next.js não pode ter rotas em `/api`: o gateway manda `/api/*` para a api. O health do web é `/healthz`.
