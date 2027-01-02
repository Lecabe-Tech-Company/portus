# Plugway no Coolify — passo a passo completo

Guia para colocar o Plugway no ar em `https://plugway.lecabe.com.br` usando o Coolify v4.
Siga na ordem. Cada etapa diz **onde clicar**, **o que preencher** e **como conferir** antes de seguir.

> Resumo da arquitetura: 3 resources no mesmo projeto do Coolify.
>
> | Resource | Tipo | Para quê |
> |---|---|---|
> | `plugway-postgres` | PostgreSQL 17 | banco de dados |
> | `plugway-redis` | Redis 7 | rate limit e cache |
> | `plugway` | Docker Compose (repo `Lecabe-Tech-Company/plugway`) | gateway, plugway-web, plugway-api, plugway-mcp, plugway-runner |
>
> ```
> Internet ─▶ Traefik do Coolify (TLS) ─▶ gateway :80 (Caddy)
>                                           ├─ /api/*        ─▶ plugway-api :3001 ─▶ Postgres, Redis
>                                           ├─ /mcp, OAuth   ─▶ plugway-mcp :3002 ─▶ plugway-runner :3003
>                                           └─ resto         ─▶ plugway-web :3000
> ```

---

## Etapa 0 — Pré-requisitos do servidor

Faça isso **uma vez**, por SSH no servidor onde o Coolify roda.

### 0.1 Recursos mínimos

- **RAM**: 4 GB livres no mínimo (o build do Next.js e do Nest consome ~2–3 GB). 8 GB recomendado.
- **Disco**: 15 GB livres (imagens + cache de pacotes npm/uvx dos MCPs).
- **CPU**: 2 vCPU ou mais.

Conferir:

```sh
free -h
df -h /
nproc
```

### 0.2 cgroup v2 (obrigatório para o runner limitar memória/CPU de cada MCP)

```sh
stat -fc %T /sys/fs/cgroup
```

- Saída `cgroup2fs` → ok.
- Saída `tmpfs` → host está em cgroup v1. Em Ubuntu/Debian, adicione `systemd.unified_cgroup_hierarchy=1` em `GRUB_CMDLINE_LINUX` no `/etc/default/grub`, rode `sudo update-grub` e reinicie o servidor.

### 0.3 Arquitetura, user namespaces e módulo `tun` (obrigatórios para o nsjail)

```sh
sysctl kernel.apparmor_restrict_unprivileged_userns 2>/dev/null
sysctl user.max_user_namespaces
uname -m; ls -l /dev/net/tun
```

- `kernel.apparmor_restrict_unprivileged_userns = 1` (Ubuntu 23.10+) pode impedir o sandbox. Não desligue: a trava protege o servidor inteiro. Siga com o deploy e decida pelo resultado da Etapa 8.1.
- `user.max_user_namespaces` precisa ser maior que `0` (o padrão já é).
- `uname -m` precisa responder `x86_64`. Em ARM64 o filtro de operações não compila, e os conectores de pacote são recusados: use outro servidor.
- Se `/dev/net/tun` não existir, os conectores de pacote são recusados. Carregue o módulo, também após reiniciar: `echo tun | sudo tee /etc/modules-load.d/tun.conf && sudo modprobe tun`

### 0.4 Anote o IP público do servidor

```sh
curl -4 -s https://ifconfig.me; echo
```

Guarde esse IP. Ele vai na variável `RUNNER_DENY_EXTRA` (Etapa 5), para que os MCPs isolados **não** consigam acessar o painel do Coolify, o SSH ou outras portas do próprio servidor.

---

## Etapa 1 — DNS

No painel do seu provedor de DNS do domínio `lecabe.com.br`:

1. Crie um registro:
   - **Tipo**: `A`
   - **Nome**: `plugway`
   - **Valor**: IP público do servidor (Etapa 0.4)
   - **TTL**: 300 (ou automático)
   - Se usar **Cloudflare**: deixe a nuvem **cinza (DNS only)** no primeiro deploy, para o Let's Encrypt do Coolify emitir o certificado. Depois pode ligar o proxy laranja, com SSL/TLS em modo **Full (strict)**.
2. Conferir (pode levar alguns minutos):

   ```sh
   nslookup plugway.lecabe.com.br
   ```

   Deve responder com o IP do servidor.

---

## Etapa 2 — Gerar os segredos

No seu computador (Git Bash, WSL ou o próprio servidor), gere **e guarde num gerenciador de senhas**:

```sh
openssl rand -hex 32   # → RUNNER_SHARED_SECRET
openssl rand -hex 32   # → ENCRYPTION_KEY
```

> ⚠️ **`ENCRYPTION_KEY` é crítica.** Ela cifra no banco os segredos dos MCPs (API keys dos usuários), os tokens OAuth de terceiros e os client secrets. Se ela for perdida ou trocada depois do primeiro uso, **todos esses segredos ficam ilegíveis** e cada usuário terá que reconfigurar tudo. Guarde uma cópia fora do Coolify.

---

## Etapa 3 — Projeto e bancos no Coolify

### 3.1 Criar o projeto

1. Menu lateral → **Projects** → **+ Add**.
2. **Name**: `Plugway` → **Continue**.
3. Abra o projeto → ambiente **production**.

### 3.2 PostgreSQL

1. Dentro do ambiente → **+ New** → **Databases** → **PostgreSQL**.
2. Escolha a imagem **PostgreSQL 17** (`postgres:17-alpine`).
3. Selecione o **mesmo servidor** onde o app vai rodar.
4. Na tela do resource:
   - **Name**: `plugway-postgres`
   - **Username**: `plugway`
   - **Password**: deixe a gerada pelo Coolify (forte)
   - **Initial Database**: `plugway`
   - **Make it publicly available**: **desligado** (o banco não deve ficar exposto na internet).
5. Clique **Save** e depois **Start**.
6. Aguarde o status ficar **Running (healthy)**.
7. Copie o campo **Postgres URL (internal)**. Formato:

   ```
   postgres://plugway:SENHA@<uuid-do-resource>:5432/plugway
   ```

   Esse é o `DATABASE_URL`.

### 3.3 Backups do Postgres (recomendado já agora)

1. No `plugway-postgres` → aba **Backups** → **+ Add**.
2. **Frequency**: `0 3 * * *` (todo dia às 3h).
3. Se tiver um S3 configurado em **Storages**, marque **Save to S3**.
4. **Save**. Clique **Backup Now** uma vez para testar.

### 3.4 Redis

1. **+ New** → **Databases** → **Redis**.
2. Imagem **Redis 7** (`redis:7.2`), mesmo servidor.
3. **Name**: `plugway-redis`. **Make it publicly available**: **desligado**.
4. **Save** → **Start** → aguarde **Running (healthy)**.
5. Copie **Redis URL (internal)**:

   ```
   redis://default:SENHA@<uuid-do-resource>:6379/0
   ```

   Esse é o `REDIS_URL`.

---

## Etapa 4 — Resource do app (Docker Compose)

### 4.1 Dar acesso ao repositório privado

O repo `Lecabe-Tech-Company/plugway` é privado. O Coolify precisa de uma **GitHub App**:

1. Menu lateral → **Sources** → **+ Add** → **GitHub App**.
2. **Name**: `lecabe-github`. **Organization**: `Lecabe-Tech-Company`.
3. **Continue** → **Register Now**. O GitHub abre: confirme a criação da App na organização.
4. Em seguida, **Install** a App na organização, escolhendo **Only select repositories** → `plugway`.
5. De volta ao Coolify, a source deve aparecer como conectada.

> Se a source já existir (usada por outros projetos Lecabe), apenas edite a instalação da App no GitHub (**Settings → GitHub Apps → Configure**) e adicione o repo `plugway`.

### 4.2 Criar o resource

1. Projeto **Plugway** → **production** → **+ New**.
2. **Private Repository (with GitHub App)** → escolha `lecabe-github`.
3. **Repository**: `plugway`. **Branch**: `main`.
4. **Build Pack**: **Docker Compose**.
5. **Base Directory**: `/`.
6. **Docker Compose Location**: `/docker-compose.yml`.
7. **Continue**. O Coolify lê o compose e lista os serviços: `gateway`, `plugway-web`, `plugway-api`, `plugway-mcp`, `plugway-runner`.
8. **Name** do resource: `plugway`.

### 4.3 Rede (obrigatório)

Sem isso, a api e o mcp não acham o Postgres e o Redis.

1. No resource `plugway` → aba **Advanced** (ou **General**, conforme a versão).
2. Marque **Connect To Predefined Network**.
3. **Save**.

### 4.4 Domínio — somente no `gateway`

Na aba **General**, cada serviço tem um campo **Domains**:

| Serviço | Domains |
|---|---|
| `gateway` | `https://plugway.lecabe.com.br` |
| `plugway-web` | *(vazio)* |
| `plugway-api` | *(vazio)* |
| `plugway-mcp` | *(vazio)* |
| `plugway-runner` | *(vazio — nunca exponha o runner)* |

- O Caddy do `gateway` escuta na porta 80; o Coolify já encaminha para ela. Se o Coolify reclamar da porta, use `https://plugway.lecabe.com.br:80` (o `:80` é a porta **do container**, não a pública).
- **Save**.

---

## Etapa 5 — Variáveis de ambiente

Resource `plugway` → aba **Environment Variables**. O Coolify já lista as variáveis obrigatórias que leu do compose. Preencha:

| Variável | Valor | Obrigatória | Observação |
|---|---|---|---|
| `DATABASE_URL` | Postgres URL (internal) — Etapa 3.2 | sim | |
| `REDIS_URL` | Redis URL (internal) — Etapa 3.4 | sim | |
| `APP_URL` | `https://plugway.lecabe.com.br` | sim | sem barra no final |
| `ENCRYPTION_KEY` | gerada na Etapa 2 | sim | **nunca trocar depois** |
| `RUNNER_SHARED_SECRET` | gerada na Etapa 2 | sim | |
| `RUNNER_DENY_EXTRA` | `<IP público>/32` — Etapa 0.4 | sim (segurança) | ex. `203.0.113.10/32`. Até 23 faixas IPv4 e 26 IPv6; acima disso, os pacotes são recusados ([detalhes](ENV.md#runner_deny_extra)) |
| `ADMIN_EMAILS` | seu email, ex. `voce@lecabe.com.br` | recomendado | quem se cadastrar com esse email vira admin |
| `RESEND_API_KEY` | chave da Resend (Etapa 6) | recomendado | sem ela os emails só saem no log |
| `MAIL_FROM` | `Plugway <no-reply@lecabe.com.br>` | não | domínio precisa estar verificado na Resend |
| `RUNNER_MEM_LIMIT` | `4g` | não | teto de RAM do container runner inteiro |
| `RUNNER_CPUS` | `2` | não | teto de CPU do runner |

Para cada variável:

- **Is Build Variable?** → **desmarcado** (todas são de runtime).
- **Is Literal?** → **marcado** nas que têm caracteres especiais (`$`, `#`, `@` na senha das URLs). Evita que o Coolify tente interpolar.
- Clique **Save** ao final.

> Dica: você pode usar **Developer view** e colar tudo de uma vez no formato `CHAVE=valor`, uma por linha.

---

## Etapa 6 — Email com Resend (pode fazer depois, mas antes de abrir para usuários)

1. Acesse resend.com → **Domains** → **Add Domain** → `lecabe.com.br` (ou um subdomínio, ex. `mail.lecabe.com.br`).
2. A Resend mostra registros **MX**, **TXT (SPF)** e **TXT/CNAME (DKIM)**. Crie todos no seu DNS.
3. Aguarde o status **Verified**.
4. **API Keys** → **Create API Key** → permissão **Sending access**, domínio `lecabe.com.br`.
5. Cole a chave em `RESEND_API_KEY` (Etapa 5) e confira que `MAIL_FROM` usa esse domínio.
6. Redeploy (Etapa 7) para a api pegar a variável.

Sem a Resend o sistema funciona, mas os links de confirmação de email e de reset de senha aparecem **apenas no log da api** (veja Etapa 9.1).

---

## Etapa 7 — Primeiro deploy

1. Resource `plugway` → botão **Deploy**.
2. Acompanhe em **Deployments** → o deploy em andamento → **Show logs**.
3. O primeiro build demora **8–15 minutos** (compila o nsjail, instala dependências, builda Next e Nest). Os seguintes usam cache e são mais rápidos.
4. Ao final, todos os serviços devem aparecer **Running**. Em 1–2 minutos devem virar **healthy**:
   - `gateway`, `plugway-web`, `plugway-api`, `plugway-mcp`: healthy.
   - `plugway-runner`: healthy indica que o serviço responde. `sandbox.ok` informa o estado geral do sandbox. Os limites do processo são conferidos antes de cada envio ao conector; se não puderem ser confirmados, o campo fica falso até a próxima confirmação da proteção geral.

A api roda as **migrações do banco sozinha** ao iniciar (`prisma migrate deploy`). Não precisa rodar nada manualmente.

### Se o build falhar

| Sintoma no log | Causa provável | O que fazer |
|---|---|---|
| `Killed` / `exit code 137` durante `npm run build` | falta de RAM | liberar memória ou adicionar swap: `sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile` |
| `repository not found` | GitHub App sem acesso ao repo | Etapa 4.1 |
| `required variable DATABASE_URL is missing` | variável vazia | Etapa 5 |

---

## Etapa 8 — Verificações

Abra no navegador (ou `curl`):

1. `https://plugway.lecabe.com.br/` → landing do Plugway com cadeado (HTTPS válido).
2. `https://plugway.lecabe.com.br/api/health` → `checks.postgres.ok` e `checks.redis.ok` iguais a `true`.
3. `https://plugway.lecabe.com.br/mcp/health` → `checks.runner.ok` e `checks.redis.ok` iguais a `true`. Confira separadamente `sandbox.ok = true` antes de liberar conectores de pacote.
4. `https://plugway.lecabe.com.br/.well-known/oauth-authorization-server` → JSON com `issuer` = `https://plugway.lecabe.com.br`.

### 8.1 Teste do sandbox (obrigatório antes de liberar para usuários)

1. Resource `plugway` → aba **Terminal** → escolha o container **plugway-runner** → **Connect**.
2. Rode:

   ```sh
   node dist/selftest.js
   ```

3. Esperado na última linha: `N/N verificações passaram`.
4. Teste também que os jails não alcançam os serviços internos e o host. Descubra os IPs internos no servidor (SSH):

   ```sh
   docker ps --format '{{.Names}}' | grep -E 'plugway|postgres|redis'
   docker inspect -f '{{.Name}} {{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' $(docker ps -q)
   ```

   E rode no terminal do runner, trocando pelos IPs reais:

   ```sh
   SELFTEST_DENY="<ip-postgres>:5432,<ip-redis>:6379,<ip-api>:3001,<ip-publico>:8000,<ip-publico>:22,169.254.169.254:80" node dist/selftest.js
   ```

   Cada rodada só passa com código de saída 0 (confira com `echo $?` logo depois) e o resumo `N/N` na última linha. **Com `FAIL`, outro código ou sem o resumo, não libere o cadastro público** e siga [o que fazer](#se-o-selftest-não-passar). `SKIP` também não aprova: nem o runner alcançou o alvo. Confira o IP e a porta; se estiverem certos, registre o alvo como não verificado. Para exigir resposta de um alvo, passe-o em `SELFTEST_REQUIRE`.

---

## Etapa 9 — Primeiro acesso e conta admin

### 9.1 Cadastro

1. Acesse `https://plugway.lecabe.com.br/register`.
2. Cadastre-se **com o email que está em `ADMIN_EMAILS`**.
3. Confirme o email:
   - Com Resend: clique no link recebido.
   - Sem Resend: resource `plugway` → **Logs** → serviço **api** → procure a linha `Confirmar email: https://plugway.lecabe.com.br/verify-email?token=...` e abra esse link.
4. Faça login.

### 9.2 Ativar MFA (obrigatório para admin)

O painel **Admin** só abre com verificação em duas etapas ativa.

1. **Configurações** → **Verificação em duas etapas** → **Ativar**.
2. Escaneie o QR code no app autenticador (Google Authenticator, 1Password, Authy).
3. Digite o código de 6 dígitos → **Confirmar**.
4. **Guarde os códigos de recuperação** (eles aparecem só uma vez).
5. Menu **Admin** agora abre.

### 9.3 Primeiro MCP de teste

1. **Catálogo** → **Enviar MCP**:
   - Nome: `Everything`; Slug: `everything`
   - Tipo: Pacote (npx / uvx); Runtime: Node
   - Pacote com versão: `@modelcontextprotocol/server-everything@2025.9.12`
   - Visibilidade: Público
2. **Admin** → **Templates** → **Aprovar**.
3. **Catálogo** → **Instalar** → **Instalar**. Em alguns segundos o status vai de *Iniciando* para *Ativo* com a lista de tools.
4. **Credenciais** → **Nova credencial** → marque `everything` → **Criar** → copie o token `plw_...` (aparece uma vez só).
5. Conecte um cliente, ex. Claude Code:

   ```sh
   claude mcp add --transport http plugway https://plugway.lecabe.com.br/mcp --header "Authorization: Bearer plw_SEU_TOKEN"
   ```

   Ou sem token (OAuth, o navegador abre a tela de consentimento):

   ```sh
   claude mcp add --transport http plugway https://plugway.lecabe.com.br/mcp
   ```

6. Peça ao agente: *"use list_mcp_tools e depois chame everything.echo com 'oi'"*. A chamada aparece em **Chamadas**.

---

## Etapa 10 — OAuth de MCPs de terceiros (quando for usar)

Alguns MCPs remotos (ex. GitHub, Notion, Linear) exigem login OAuth do usuário no serviço.

- **Provedor com registro dinâmico (DCR)**: nada a configurar. O usuário clica **Autorizar** na tela do MCP.
- **Provedor sem DCR**: crie um app OAuth no provedor com:
  - **Callback / Redirect URL**: `https://plugway.lecabe.com.br/api/oauth/upstream/callback`
  - Copie **Client ID** e **Client Secret**.
  - No Plugway: **Admin** → **Templates** → no template → **App OAuth** → cole e salve. Vale para todos os usuários desse template.
  - Alternativa: cada usuário pode usar o próprio app em **Meus MCPs** → MCP → **Usar meu app OAuth**.

---

## Etapa 11 — Atualizações (deploy contínuo)

1. Resource `plugway` → **Advanced** → ative **Auto Deploy** (com a GitHub App, o push em `main` dispara o deploy sozinho).
2. Ou manualmente: **Deploy** após cada push.
3. **Rollback**: **Deployments** → escolha um deploy anterior → **Rollback**.
4. Migrações de banco rodam sozinhas no start da api. Antes de deploys com migração grande, faça **Backup Now** no Postgres.

---

## Problemas comuns

| Sintoma | Causa | Solução |
|---|---|---|
| `502 Bad Gateway` em todo o site | gateway subiu, web/api ainda não | aguarde 1–2 min; veja logs do `web` e do `api` |
| `/api/health` com `checks.postgres.ok=false` | sem rede predefinida ou URL errada | Etapa 4.3; confira `DATABASE_URL` (use a URL **internal**) |
| api reinicia em loop com erro de `ENCRYPTION_KEY` | chave vazia ou tamanho errado | precisa ter 64 caracteres hex (`openssl rand -hex 32`) |
| `sandbox.ok=false` e runner respondendo | firewall, limites por processo, módulo `tun` ou nsjail indisponíveis | confira os logs do runner, as Etapas 0.2 e 0.3 e os [limites por processo](../DEPLOY.md#checklist-do-primeiro-deploy). Reinicie o runner após corrigir a causa. |
| MCP fica em *Erro* ao instalar | pacote ou versão inexistente, ou falta de variável obrigatória | abra o MCP: a mensagem de erro aparece no topo |
| Certificado HTTPS inválido | DNS ainda propagando ou Cloudflare com proxy ligado no 1º deploy | Etapa 1; no Coolify, **Redeploy** depois do DNS ok |
| Email não chega | domínio não verificado na Resend | Etapa 6; enquanto isso use o link do log da api |
| Login funciona mas desloga ao recarregar | `APP_URL` diferente do domínio acessado | `APP_URL` precisa ser exatamente `https://plugway.lecabe.com.br` |
| OAuth de terceiro volta com erro `redirect_uri` | callback cadastrado errado no provedor | use exatamente `https://plugway.lecabe.com.br/api/oauth/upstream/callback` |

### Se o `selftest` não passar

Ele só informa o resultado, sem recusar os conectores de pacote. Pare o runner e só o religue como descreve o [DEPLOY.md](../DEPLOY.md#privilégios-do-runner), que também vale contra novos deploys. Não use `privileged: true`.

---

## Checklist final

- [ ] DNS `plugway.lecabe.com.br` aponta para o servidor
- [ ] Host x86-64, com cgroup v2, user namespaces e módulo `tun`
- [ ] `plugway-postgres` e `plugway-redis` healthy, sem acesso público
- [ ] Backup diário do Postgres configurado
- [ ] `ENCRYPTION_KEY` guardada fora do Coolify
- [ ] Domínio só no `gateway`; **Connect To Predefined Network** ligado
- [ ] Todos os 5 serviços healthy
- [ ] `/api/health` e `/mcp/health` ok; `sandbox.ok = true` no MCP para liberar conectores de pacote
- [ ] `node dist/selftest.js` com código de saída 0 e resumo `N/N` (inclusive com `SELFTEST_DENY`), e cada `SKIP` conferido
- [ ] Conta admin criada, com MFA ativo
- [ ] MCP de teste instalado e chamado por um agente
- [ ] Resend verificada (antes de abrir cadastro público)
