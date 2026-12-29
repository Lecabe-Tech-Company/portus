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
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
let built;

function run(command, args, cwd, label) {
  const p = spawnSync(command, args, { cwd, encoding: 'utf8', shell: process.platform === 'win32', windowsHide: true, timeout: 900000, maxBuffer: 64 * 1024 * 1024 });
  if (p.status !== 0) throw new Error(`${label} falhou: ${p.error?.message ?? ''}${(p.stdout ?? '').slice(-2000)}${(p.stderr ?? '').slice(-2000)}`);
}

// PLUGWAY_PREVIOUS_BUILD aponta para uma árvore já pronta (o gate prepara uma vez e reaproveita nas rodadas).
function previousBuild() {
  if (built) return built;
  const given = process.env.PLUGWAY_PREVIOUS_BUILD;
  if (given) {
    for (const f of ['packages/core/dist/index.js', 'apps/mcp/dist/hub.js']) {
      if (!fs.existsSync(path.join(given, f))) throw new Error('PLUGWAY_PREVIOUS_BUILD sem ' + f);
    }
    return (built = given);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plugway-previous-'));
  const tar = dir + '.tar';
  // A versão anterior precisa estar no histórico do repositório: o Baseline faz o checkout completo por isso.
  run('git', ['archive', '--format=tar', '-o', tar, PREVIOUS_COMMIT], repo, 'git archive do commit anterior');
  // Caminhos relativos à pasta temporária: o tar do Git para Windows lê "C:" de um caminho absoluto como nome de máquina.
  run('tar', ['-xf', path.basename(tar), '-C', path.basename(dir)], os.tmpdir(), 'extração da versão anterior');
  fs.rmSync(tar, { force: true });
  run(npm, ['ci', '--workspace', '@plugway/shared', '--workspace', '@plugway/core', '--workspace', '@plugway/mcp', '--include=dev', '--no-audit', '--no-fund'], dir, 'npm ci da versão anterior');
  run(npm, ['run', 'prisma:generate', '-w', '@plugway/core'], dir, 'prisma generate da versão anterior');
  run(npm, ['run', 'build', '-w', '@plugway/shared', '-w', '@plugway/core'], dir, 'build de shared e core da versão anterior');
  run(npm, ['run', 'build', '-w', '@plugway/mcp'], dir, 'build do hub da versão anterior');
  return (built = dir);
}

function removePreviousBuild() {
  if (built && !process.env.PLUGWAY_PREVIOUS_BUILD) fs.rmSync(built, { recursive: true, force: true });
  built = undefined;
}

module.exports = { previousBuild, removePreviousBuild, PREVIOUS_COMMIT };
