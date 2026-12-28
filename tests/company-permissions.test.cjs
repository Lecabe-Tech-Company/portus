// PORT-24 entrega 1: canUse e canManage, os dois pontos centrais (RN-COMP-04). Funções puras, sem banco.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { canUse, canManage, manageCapabilities } = require('../packages/core/dist');

const company = { id: 'company-a', ownerId: 'user-owner' };
const resource = (overrides = {}) => ({ kind: 'mcp', companyId: 'company-a', ...overrides });
const use = (overrides = {}) => ({ userId: 'user-owner', company, resource: resource(), ...overrides });

test('canUse: o dono usa MCP, API e skill da própria company', () => {
  for (const kind of ['mcp', 'api', 'skill']) assert.equal(canUse(use({ resource: resource({ kind }) })), true, kind);
});

test('canUse: quem não é dono é negado, mesmo com o recurso na company', () => {
  assert.equal(canUse(use({ userId: 'user-member' })), false);
});

test('canUse: recurso de outra company é negado ao dono da company do contexto', () => {
  assert.equal(canUse(use({ resource: resource({ companyId: 'company-b' }) })), false);
});

test('canUse: entrada ausente ou inválida nega', () => {
  const invalid = [
    undefined, null, 'x', 42, {},
    use({ userId: '' }), use({ userId: undefined }), use({ company: null }),
    use({ company: { id: 'company-a' } }), use({ company: { id: '', ownerId: '' } }), use({ resource: null }),
    use({ resource: resource({ kind: 'database' }) }), use({ resource: resource({ companyId: '' }) }),
  ];
  for (const bad of invalid) assert.equal(canUse(bad), false, JSON.stringify(bad));
});

test('canUse: exceção ao ler a entrada nega em vez de propagar', () => {
  const hostile = { get userId() { throw new Error('boom'); }, company, resource: resource() };
  assert.equal(canUse(hostile), false);
});

test('canManage: dono e admin fazem as ações de dono e admin, inclusive cadastrar, editar e apagar recursos', () => {
  for (const role of ['owner', 'admin']) {
    for (const action of ['invite_member', 'remove_member', 'manage_teams', 'manage_grants', 'manage_resources']) {
      assert.equal(canManage({ role, action }), true, role + ' ' + action);
    }
  }
});

test('canManage: só o dono promove, rebaixa, remove admin, transfere e renomeia', () => {
  for (const action of ['promote_admin', 'demote_admin', 'remove_admin', 'transfer_ownership', 'rename_company']) {
    assert.equal(canManage({ role: 'owner', action }), true, 'owner ' + action);
    assert.equal(canManage({ role: 'admin', action }), false, 'admin ' + action);
  }
});

test('canManage: membro comum não executa nenhuma ação de gestão', () => {
  for (const action of Object.keys(manageCapabilities('owner'))) assert.equal(canManage({ role: 'member', action }), false, action);
});

test('canManage: papel ou ação desconhecidos, entrada inválida e exceção negam', () => {
  const hostile = { get role() { throw new Error('boom'); }, action: 'invite_member' };
  const invalid = [
    undefined, null, {}, { role: 'owner' }, { action: 'invite_member' }, { role: 'root', action: 'invite_member' },
    { role: 'owner', action: 'delete_everything' }, { role: ['owner'], action: 'invite_member' },
    { role: 'Owner', action: 'invite_member' }, { role: 'owner', action: 'constructor' }, { role: 'owner', action: '__proto__' },
    { role: 'toString', action: 'invite_member' }, hostile,
  ];
  for (const bad of invalid) assert.equal(canManage(bad), false);
});

test('manageCapabilities: entrega a resposta de canManage para toda ação, que a tela usa para desenhar', () => {
  const owner = manageCapabilities('owner');
  assert.equal(Object.keys(owner).length, 10);
  assert.ok(Object.values(owner).every((v) => v === true));
  const admin = manageCapabilities('admin');
  assert.deepEqual(Object.entries(admin).filter(([, v]) => !v).map(([k]) => k).sort(),
    ['demote_admin', 'promote_admin', 'remove_admin', 'rename_company', 'transfer_ownership']);
  assert.ok(Object.values(manageCapabilities('member')).every((v) => v === false));
  assert.ok(Object.values(manageCapabilities(undefined)).every((v) => v === false));
});
