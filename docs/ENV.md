# Variáveis de ambiente do Plugway (Coolify)

Onde configurar: Coolify → projeto **Plugway** → app **plugway** → **Environment Variables**.
Todas já foram cadastradas no primeiro deploy, exceto `RESEND_API_KEY`. Depois de alterar qualquer valor, faça **Redeploy**.

Legenda:
- **Obrigatória**: o compose falha sem ela (`${VAR:?}`).
- **Opcional**: tem padrão ou pode ficar vazia.
- **Serviços**: quais containers leem a variável.

---

## DATABASE_URL

- **Obrigatória** · Serviços: `api`, `mcp`
- Conexão com o Postgres. A `api` roda `prisma migrate deploy` com ela a cada start.
- Formato: `postgresql://USUARIO:SENHA@HOST:5432/BANCO`
- No Coolify, o `HOST` é o UUID do recurso `plugway-postgres` (`9liinikhavyotho93sbgmrv9`). Funciona porque o app tem **Connect To Predefined Network** ligado.
- Para conferir ou copiar: recurso `plugway-postgres` → **Postgres URL (internal)**.
- Se trocar a senha do banco, atualize aqui também.

## REDIS_URL

- **Obrigatória** · Serviços: `api`, `mcp`
- Conexão com o Redis: sessões, rate limit, cache de lista de tools, pub/sub entre `api` e `mcp`.
- Formato: `redis://default:SENHA@HOST:6379/0`
- `HOST` = UUID do recurso `plugway-redis` (`v60mktvo9slv8vdj59kcri9u`). Copie de **Redis URL (internal)** no recurso.

## APP_URL

- **Opcional** (padrão `https://plugway.lecabe.com.br`) · Serviços: `api`, `mcp`
- URL pública do Plugway, sem barra no final.
- Usada em: links de email (verificação, reset), `issuer` do OAuth, callback do OAuth de terceiros (`APP_URL/api/oauth/upstream/callback`), checagem de origem (CSRF) e cookies.
- Precisa bater exatamente com o domínio configurado no serviço `gateway`. Se mudar o domínio, mude aqui e nos apps OAuth de terceiros cadastrados (GitHub, Google etc.).

## ENCRYPTION_KEY

- **Obrigatória** · Serviços: `api`, `mcp`
- Chave AES-256-GCM que cifra os segredos guardados no banco: env vars dos MCPs, tokens OAuth de terceiros, segredos TOTP.
- Formato: 32 bytes, em 64 caracteres hex ou base64. Gerar: `openssl rand -hex 32`.
- **Nunca troque nem perca esta chave depois do primeiro uso.** Sem ela, todos os segredos salvos ficam ilegíveis e os usuários precisam reconfigurar tudo.
- Guarde uma cópia num gerenciador de senhas.

## RUNNER_SHARED_SECRET

- **Obrigatória** · Serviços: `api`, `mcp`, `runner`
- Segredo compartilhado que autentica as chamadas internas ao `runner` (quem pede para subir/chamar um MCP stdio).
- Formato: string aleatória longa. Gerar: `openssl rand -hex 32`.
- Pode ser trocada a qualquer momento; basta redeploy (todos os serviços leem o mesmo valor).

## RUNNER_DENY_EXTRA

- **Opcional** (padrão vazio) · Serviço: `runner`
- Lista de faixas de IP (CIDR, separadas por vírgula) que os MCPs rodando no sandbox **não** podem acessar, além das redes privadas já bloqueadas por padrão.
- Use o IP público do próprio servidor: `2.25.124.248/32`. Isso impede um MCP malicioso de acessar o painel do Coolify ou outros serviços da VPS pelo IP público.
- Se o servidor mudar de IP, atualize.
- Até 23 faixas IPv4 e 26 IPv6. Acima disso, o runner recusa todos os pacotes, mas continua no ar: `/mcp/health` mostra `checks.runner.ok` verdadeiro e `sandbox.ok` falso, e o log de partida traz `firewall do sandbox indisponível`.

## ADMIN_EMAILS

- **Opcional** (padrão vazio) · Serviço: `api`
- Emails (separados por vírgula) que viram **admin** automaticamente: no cadastro, ou no próximo login se a conta já existia. Remover um email da lista não rebaixa a conta.
- Admin aprova MCPs no catálogo compartilhado e acessa `/admin`. MFA (TOTP) é obrigatório para admin.
- Sem nenhum email aqui, ninguém vira admin.

## RESEND_API_KEY

- **Opcional** (padrão vazio) · Serviço: `api`
- Chave da API do Resend para enviar emails (verificação de conta, reset de senha, avisos).
- **Ainda não configurada.** Enquanto estiver vazia, os emails não saem: o link aparece só no log do container `api`.
- Como obter: resend.com → **Domains** → adicione `lecabe.com.br` e crie os registros DNS → **API Keys** → crie uma chave com permissão *Sending access*.

## MAIL_FROM

- **Opcional** (padrão `Plugway <no-reply@lecabe.com.br>`) · Serviço: `api`
- Remetente dos emails.
- O domínio do endereço precisa estar verificado no Resend, senão o envio é rejeitado.

## RUNNER_MEM_LIMIT

- **Opcional** (padrão `4g`) · Serviço: `runner` (limite do container)
- Memória máxima do container `runner` inteiro, somando todos os MCPs stdio rodando.
- Formato Docker: `2g`, `4g`, `512m`. Ajuste conforme a RAM livre da VPS.

## RUNNER_CPUS

- **Opcional** (padrão `2`) · Serviço: `runner` (limite do container)
- Quantidade de CPUs que o `runner` pode usar. Aceita fração (`1.5`).

---

## Resumo

| Variável | Obrigatória | Status no Coolify |
|---|---|---|
| `DATABASE_URL` | sim | configurada |
| `REDIS_URL` | sim | configurada |
| `APP_URL` | não | configurada |
| `ENCRYPTION_KEY` | sim | configurada, **salve uma cópia** |
| `RUNNER_SHARED_SECRET` | sim | configurada |
| `RUNNER_DENY_EXTRA` | não | configurada (`2.25.124.248/32`) |
| `ADMIN_EMAILS` | não | configurada |
| `RESEND_API_KEY` | não | configurada |
| `MAIL_FROM` | não | configurada |
| `RUNNER_MEM_LIMIT` | não | padrão (`4g`) |
| `RUNNER_CPUS` | não | padrão (`2`) |

## PLUGWAY_OAUTH_<PROVEDOR>_CLIENT_ID / _CLIENT_SECRET

- **Opcionais** · Serviços: `api`, `mcp`
- Apps OAuth dos conectores oficiais (OC-03). Provedores atuais: `GOOGLE`, `GITHUB` e `SLACK`. Sem o par completo, os conectores daquele provedor ficam ocultos no catálogo.
- Passo a passo de como criar cada app e obter os valores: [OAUTH-APPS-COOLIFY](OAUTH-APPS-COOLIFY.md).
- Nunca são gravadas no banco. Para trocar, siga a seção 6 do guia.
