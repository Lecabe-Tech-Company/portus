// Constrói, uma vez por processo, a versão anterior do Plugway (o commit abaixo) com o próprio cliente Prisma dela,
// para provar que a mesma chave funciona nas duas versões. Os testes antigos continuam sem alteração e o cliente novo
// não pode ler o schema antigo, então a versão anterior roda em outro processo e outra árvore de dependências.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// Último commit da main antes da company: o "antes" da migração 20261228120000_company.
const PREVIOUS_COMMIT = 'd63df35dd9f7b560434d697a5f3a67c44712fe09';
const repo = path.resolve(__dirname, '../..');
const STAMP = '.plugway-previous-build.json';
const SCHEMA = 'packages/core/prisma/schema.prisma';
let built;

// Sem shell: cada argumento chega inteiro ao programa, mesmo com espaço no caminho.
function run(command, args, cwd, label) {
  const p = spawnSync(command, args, { cwd, encoding: 'utf8', windowsHide: true, timeout: 900000, maxBuffer: 64 * 1024 * 1024 });
  if (p.status !== 0) throw new Error(`${label} falhou: ${p.error?.message ?? ''}${(p.stdout ?? '').slice(-2000)}${(p.stderr ?? '').slice(-2000)}`);
  return p.stdout;
}

// O npm roda pelo próprio Node: o .cmd do Windows exigiria um shell.
function npmCli() {
  const bin = path.dirname(process.execPath);
  const found = [process.env.npm_execpath, path.join(bin, 'node_modules/npm/bin/npm-cli.js'), path.join(bin, '../lib/node_modules/npm/bin/npm-cli.js')]
    .find((f) => f && f.endsWith('npm-cli.js') && fs.existsSync(f));
  if (!found) throw new Error('npm-cli.js não encontrado ao lado do Node');
  return found;
}
const npm = (args, cwd, label) => run(process.execPath, [npmCli(), ...args], cwd, label);

// O Prisma grava a cópia do schema reformatada (espaços e ordem dos campos de cada bloco mudam): cada bloco (model, enum,
// generator) fica com as suas próprias linhas, então uma linha movida para outro modelo é diferença.
function schemaBlocks(text) {
  const blocks = {};
  let current = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/\s+/g, ' ');
    if (!line) continue;
    const open = /^(\w+) (\w+) \{$/.exec(line);
    if (!current && open) { current = open[1] + ' ' + open[2]; blocks[current] = []; continue; }
    if (current && line === '}') { blocks[current].sort(); current = ''; continue; }
    (blocks[current || '(fora de bloco)'] ??= []).push(line);
  }
  if (current) throw new Error('bloco do schema sem fechamento: ' + current);
  return JSON.stringify(Object.entries(blocks).sort(([a], [b]) => (a < b ? -1 : 1)));
}
const committedSchema = () => schemaBlocks(run('git', ['show', `${PREVIOUS_COMMIT}:${SCHEMA}`], repo, 'schema do commit anterior'));

// Saídas que o build produz e que o teste executa: o cache só vale se continuam as que o build gravou no carimbo.
const ARTIFACTS = ['packages/shared/dist/index.js', 'packages/core/dist/index.js', 'apps/mcp/dist/hub.js', 'apps/mcp/dist/oauth-provider.js',
  'node_modules/.prisma/client/index.js', 'node_modules/.prisma/client/schema.prisma'];
const digest = (dir) => Object.fromEntries(ARTIFACTS.map((f) => {
  const file = path.join(dir, f);
  if (!fs.existsSync(file)) throw new Error('a versão anterior em ' + dir + ' não tem ' + f);
  return [f, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')];
}));

// Um cache só vale se foi construído deste commit, se o cliente Prisma gerado nele é o do schema deste commit e se as
// saídas compiladas são as que o build gravou.
function assertProvenance(dir) {
  let stamp;
  try { stamp = JSON.parse(fs.readFileSync(path.join(dir, STAMP), 'utf8')); } catch { stamp = null; }
  if (stamp?.commit !== PREVIOUS_COMMIT) throw new Error(`a árvore ${dir} não foi construída do commit ${PREVIOUS_COMMIT}`);
  const generated = path.join(dir, 'node_modules/.prisma/client/schema.prisma');
  if (!fs.existsSync(generated) || schemaBlocks(fs.readFileSync(generated, 'utf8')) !== committedSchema()) {
    throw new Error(`o cliente Prisma gerado em ${dir} não é o do commit ${PREVIOUS_COMMIT}`);
  }
  if (JSON.stringify(stamp.artifacts) !== JSON.stringify(digest(dir))) throw new Error(`as saídas compiladas em ${dir} não são as do build gravado no carimbo`);
}

// PLUGWAY_PREVIOUS_BUILD aponta para uma árvore já pronta (o gate prepara uma vez e reaproveita nas rodadas).
function previousBuild() {
  if (built) return built;
  const given = process.env.PLUGWAY_PREVIOUS_BUILD;
  if (given) {
    assertProvenance(given);
    return (built = given);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plugway-previous-'));
  const tar = dir + '.tar';
  try {
    // A versão anterior precisa estar no histórico do repositório: o Baseline faz o checkout completo por isso.
    run('git', ['archive', '--format=tar', '-o', tar, PREVIOUS_COMMIT], repo, 'git archive do commit anterior');
    // O tar do Git para Windows lê "C:" de um caminho absoluto como nome de máquina: caminhos relativos à pasta temporária.
    run('tar', ['-xf', path.basename(tar), '-C', path.basename(dir)], os.tmpdir(), 'extração da versão anterior');
    fs.rmSync(tar, { force: true });
    npm(['ci', '--workspace', '@plugway/shared', '--workspace', '@plugway/core', '--workspace', '@plugway/mcp', '--include=dev', '--no-audit', '--no-fund'], dir, 'npm ci da versão anterior');
    npm(['run', 'prisma:generate', '-w', '@plugway/core'], dir, 'prisma generate da versão anterior');
    npm(['run', 'build', '-w', '@plugway/shared', '-w', '@plugway/core'], dir, 'build de shared e core da versão anterior');
    npm(['run', 'build', '-w', '@plugway/mcp'], dir, 'build do hub da versão anterior');
    fs.writeFileSync(path.join(dir, STAMP), JSON.stringify({ commit: PREVIOUS_COMMIT, artifacts: digest(dir) }));
    assertProvenance(dir);
  } catch (e) {
    // Uma falha em qualquer etapa não deixa a árvore parcial nem o tar para trás.
    fs.rmSync(tar, { force: true });
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  return (built = dir);
}

function removePreviousBuild() {
  if (built && !process.env.PLUGWAY_PREVIOUS_BUILD) fs.rmSync(built, { recursive: true, force: true });
  built = undefined;
}

module.exports = { previousBuild, removePreviousBuild, PREVIOUS_COMMIT };
