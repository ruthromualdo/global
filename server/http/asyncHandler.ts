import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * Handler Express assíncrono (ou síncrono) tipado para uso com `asyncHandler`.
 * Aceita subclasses de `Request` (ex.: `RequestWithAuth`) sem exigir casts manuais nas rotas.
 */
export type AsyncRequestHandler<
  Req extends Request = Request,
  Res extends Response = Response,
> = (req: Req, res: Res, next: NextFunction) => unknown | Promise<unknown>;

/**
 * Wrapper compatível com Express 4.21.2 para rotas e middlewares `async`.
 *
 * No Express 4, promessas rejeitadas dentro de handlers `async (req, res)` não são
 * encaminhadas automaticamente para o middleware global de erro (`app.use((err, req, res, next) => ...)`),
 * podendo causar requisições penduradas ou `UnhandledPromiseRejection`.
 *
 * `asyncHandler` intercepta tanto exceções síncronas quanto promessas rejeitadas
 * e as encaminha consistentemente para `next(err)`.
 */
export function asyncHandler<
  Req extends Request = Request,
  Res extends Response = Response,
>(fn: AsyncRequestHandler<Req, Res>): RequestHandler {
  return function expressAsyncWrapper(req, res, next) {
    try {
      Promise.resolve(fn(req as Req, res as Res, next)).catch(next);
    } catch (err) {
      next(err);
    }
  };
}
