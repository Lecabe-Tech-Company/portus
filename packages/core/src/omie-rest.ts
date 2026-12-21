export const OMIE_ORIGIN = 'https://app.omie.com.br';
export const OMIE_CREDENTIAL_FIELDS = ['X-Plugway-Omie-App-Key', 'X-Plugway-Omie-App-Secret'] as const;
export const OMIE_READ_OPERATIONS = [
  { id: 'clientes', name: 'Listar clientes no Omie', path: '/geral/clientes/', call: 'ListarClientes' },
  { id: 'produtos', name: 'Listar produtos no Omie', path: '/geral/produtos/', call: 'ListarProdutos' },
  { id: 'receber', name: 'Listar contas a receber no Omie', path: '/financas/contareceber/', call: 'ListarContasReceber' },
  { id: 'pagar', name: 'Listar contas a pagar no Omie', path: '/financas/contapagar/', call: 'ListarContasPagar' },
] as const;

const credentialNames = new Set(OMIE_CREDENTIAL_FIELDS.map(field => field.toLowerCase()));

export function isOmieCredentialField(name: string): boolean {
  return credentialNames.has(name.trim().toLowerCase());
}

export function omieReadOperation(url: URL) {
  if (url.origin !== OMIE_ORIGIN || url.search) return undefined;
  return OMIE_READ_OPERATIONS.find(item => `/api/v1${item.path}` === url.pathname);
}
