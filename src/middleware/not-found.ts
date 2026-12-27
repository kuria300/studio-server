import type { Request, RequestHandler, Response } from 'express'
import { injectable } from 'tsyringe'

@injectable()
export class NotFoundMiddleware {
  readonly handle: RequestHandler = (req: Request, res: Response) => {
    res.status(404).json({
      error: { code: 'NOT_FOUND', message: `Route ${req.method} ${req.path} not found` },
    })
  }
}
