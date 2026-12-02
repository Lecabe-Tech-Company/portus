// Relatório somente leitura: modo de registro OAuth (CIMD / DCR / manual) de cada conector OAuth.
// Responde "quais apps OAuth o Plugway precisa criar". Ver docs/OC-CONECTORES-OAUTH.md (OC-00).
//
// Uso no container da API (Coolify → terminal do serviço api), a partir de /repo/apps/api:
//   node --input-type=module - < oauth-probe-report.mjs            (cole/envie o arquivo pelo stdin)
//   node --input-type=module - --json < oauth-probe-report.mjs     (saída JSON)
// Local, na raiz do repo, após `npm run build`: node scripts/oauth-probe-report.mjs
//
// Garantias: não grava no banco, não lê nem decifra tokens/secrets, não imprime IDs de usuário
// nem URLs completas de instalações próprias (só o host). Faz apenas GETs de descoberta
// (RFC 9728 / RFC 8414) pela política de rede pública do core.
import { createRequire } from 'node:module';

const require = createRequire(process.cwd() + '/');
const core = require('@plugway/core');
const { prisma, probeOAuthRegistration } = core;
const asJson = process.argv.includes('--json');

function host(url) {
  try {
    return new URL(url).host;
  } catch {
    return '(url inválida)';
  }
}

function clip(text, max = 120) {
  if (!text) return '';
  const flat = String(text).replace(/\s+/g, ' ').replace(/(bearer|token|secret|code)=?\S*/gi, '$1=[omitido]');
  return flat.length > max ? flat.slice(0, max) + '…' : flat;
}

async function main() {
  const templates = await prisma.template.findMany({
    where: { upstreamAuth: 'oauth', status: 'approved', url: { not: null }, supersededBy: { none: { status: 'approved' } } },
    select: { name: true, slug: true, url: true, visibility: true, oauthClientId: true, _count: { select: { installations: true } } },
    orderBy: { name: 'asc' },
  });
  // Instalações OAuth sem template (URL própria do usuário): agrega por host, sem identificar usuários.
  const custom = await prisma.installation.groupBy({
    by: ['url'],
    where: { upstreamAuth: 'oauth', templateId: null, url: { not: null } },
    _count: { _all: true },
  });

  const targets = [
    ...templates.map((t) => ({
      origem: 'template', nome: t.name, slug: t.slug, url: t.url, host: host(t.url),
      visibilidade: t.visibility, appNoTemplate: Boolean(t.oauthClientId), instalacoes: t._count.installations,
    })),
  ];
  const byHost = new Map();
  for (const c of custom) {
    const h = host(c.url);
    const prev = byHost.get(h);
    if (prev) prev.instalacoes += c._count._all;
    else byHost.set(h, { origem: 'url própria', nome: h, slug: '-', url: c.url, host: h, visibilidade: '-', appNoTemplate: false, instalacoes: c._count._all });
  }
  targets.push(...byHost.values());

  const rows = [];
  for (const t of targets) {
    const probe = await probeOAuthRegistration(t.url, { noCache: true });
    rows.push({
      ...t,
      url: undefined,
      modo: probe.mode,
      issuer: probe.issuer,
      provedor: probe.guide?.name ?? null,
      exigeSecret: probe.guide?.requiresSecret ?? null,
      escopos: probe.scopesSupported.slice(0, 8),
      precisaApp: probe.mode === 'manual' && !t.appNoTemplate,
      erro: clip(probe.error),
    });
  }

  if (asJson) {
    console.log(JSON.stringify({ geradoEm: new Date().toISOString(), conectores: rows }, null, 2));
    return;
  }

  console.log(`# Probe OAuth dos conectores — ${new Date().toISOString()}\n`);
  console.log('| Conector | Origem | Host | Modo | Issuer | App no template | Precisa criar app | Instalações | Erro |');
  console.log('|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    console.log(`| ${r.nome} | ${r.origem} | ${r.host} | ${r.modo} | ${r.issuer ?? '-'} | ${r.appNoTemplate ? 'sim' : 'não'} | ${r.precisaApp ? '**SIM**' : 'não'} | ${r.instalacoes} | ${r.erro || ''} |`);
  }

  const needApp = new Map();
  for (const r of rows.filter((x) => x.modo === 'manual')) {
    const key = r.provedor ?? r.issuer ?? r.host;
    const entry = needApp.get(key) ?? { conectores: [], jaTemApp: true };
    entry.conectores.push(r.nome);
    entry.jaTemApp &&= r.appNoTemplate;
    needApp.set(key, entry);
  }
  console.log('\n## Apps OAuth por provedor (modo manual)\n');
  if (!needApp.size) console.log('Nenhum conector em modo manual.');
  for (const [prov, e] of needApp) {
    console.log(`- **${prov}** — ${e.conectores.join(', ')}${e.jaTemApp ? ' (já há app em todos os templates)' : ''}`);
  }
  const unknown = rows.filter((r) => r.modo === 'unknown');
  if (unknown.length) {
    console.log(`\n${unknown.length} conector(es) em modo "unknown": a descoberta falhou (ver coluna Erro). Conferir manualmente.`);
  }
}

main()
  .catch((err) => {
    console.error('falha:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
