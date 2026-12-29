// Constrói, uma vez por processo, a versão anterior do Plugway (o commit abaixo) com o próprio cliente Prisma dela,
// para provar que a mesma chave funciona nas duas versões. Os testes antigos continuam sem alteração e o cliente novo
// não pode ler o schema antigo, então a versão anterior roda em outro processo e outra árvore de dependências.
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

// O Prisma grava a cópia do schema reformatada (espaços e ordem de alguns campos de relação mudam): compara o conjunto de linhas.
const normalized = (text) => text.split(/\r?\n/).map((l) => l.trim().replace(/\s+/g, ' ')).filter(Boolean).sort().join('\n');
const committedSchema = () => normalized(run('git', ['show', `${PREVIOUS_COMMIT}:${SCHEMA}`], repo, 'schema do commit anterior'));

// Um cache só vale se foi construído deste commit e se o cliente Prisma gerado nele é o do schema deste commit:
// os arquivos compilados sozinhos não dizem de qual versão vieram.
function assertProvenance(dir) {
  let stamp;
  try { stamp = JSON.parse(fs.readFileSync(path.join(dir, STAMP), 'utf8')); } catch { stamp = null; }
  if (stamp?.commit !== PREVIOUS_COMMIT) throw new Error(`a árvore ${dir} não foi construída do commit ${PREVIOUS_COMMIT}`);
  const generated = path.join(dir, 'node_modules/.prisma/client/schema.prisma');
  if (!fs.existsSync(generated) || normalized(fs.readFileSync(generated, 'utf8')) !== committedSchema()) {
    throw new Error(`o cliente Prisma gerado em ${dir} não é o do commit ${PREVIOUS_COMMIT}`);
  }
}

// PLUGWAY_PREVIOUS_BUILD aponta para uma árvore já pronta (o gate prepara uma vez e reaproveita nas rodadas).
function previousBuild() {
  if (built) return built;
  const given = process.env.PLUGWAY_PREVIOUS_BUILD;
  if (given) {
    for (const f of ['packages/core/dist/index.js', 'apps/mcp/dist/hub.js']) {
      if (!fs.existsSync(path.join(given, f))) throw new Error('PLUGWAY_PREVIOUS_BUILD sem ' + f);
    }
    assertProvenance(given);
    return (built = given);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plugway-previous-'));
  const tar = dir + '.tar';
  // A versão anterior precisa estar no histórico do repositório: o Baseline faz o checkout completo por isso.
  run('git', ['archive', '--format=tar', '-o', tar, PREVIOUS_COMMIT], repo, 'git archive do commit anterior');
  // O tar do Git para Windows lê "C:" de um caminho absoluto como nome de máquina: caminhos relativos à pasta temporária.
  run('tar', ['-xf', path.basename(tar), '-C', path.basename(dir)], os.tmpdir(), 'extração da versão anterior');
  fs.rmSync(tar, { force: true });
  npm(['ci', '--workspace', '@plugway/shared', '--workspace', '@plugway/core', '--workspace', '@plugway/mcp', '--include=dev', '--no-audit', '--no-fund'], dir, 'npm ci da versão anterior');
  npm(['run', 'prisma:generate', '-w', '@plugway/core'], dir, 'prisma generate da versão anterior');
  npm(['run', 'build', '-w', '@plugway/shared', '-w', '@plugway/core'], dir, 'build de shared e core da versão anterior');
  npm(['run', 'build', '-w', '@plugway/mcp'], dir, 'build do hub da versão anterior');
  fs.writeFileSync(path.join(dir, STAMP), JSON.stringify({ commit: PREVIOUS_COMMIT }));
  assertProvenance(dir);
  return (built = dir);
}

function removePreviousBuild() {
  if (built && !process.env.PLUGWAY_PREVIOUS_BUILD) fs.rmSync(built, { recursive: true, force: true });
  built = undefined;
}

module.exports = { previousBuild, removePreviousBuild, PREVIOUS_COMMIT };
