// Não usar /api aqui: o gateway manda /api/* para a api Nest.
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ service: 'web', status: 'ok' });
}
