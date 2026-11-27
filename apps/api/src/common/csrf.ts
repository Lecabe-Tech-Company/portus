import type { NextFunction, Request, Response } from 'express';

/**
 * CSRF (SPEC §9.3): mutações exigem o header X-Requested-With: plugway.
 * Um site de terceiro não consegue enviar header customizado sem preflight CORS, que a api não libera.
 * A exceção é o callback OAuth upstream (GET, validado por state assinado).
 */
export function csrfGuard(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') === 'plugway') return next();
  res.status(403).json({ statusCode: 403, message: 'Requisição bloqueada (CSRF)' });
}
