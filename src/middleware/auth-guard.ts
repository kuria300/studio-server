import type { NextFunction, Request, RequestHandler, Response } from 'express'
import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../container.js'
import type { TokenService } from '../features/authentication/token.service.js'
import { ACCESS_COOKIE } from '../features/authentication/auth.cookies.js'
import { AppError } from '../utilities/app-error.js'

@injectable()
export class AuthGuard {
  constructor(@inject(TOKENS.TokenService) private readonly tokens: TokenService) {}

  readonly handle: RequestHandler = (req: Request, _res: Response, next: NextFunction) => {
    const token: unknown = req.cookies?.[ACCESS_COOKIE]
    if (typeof token !== 'string' || token.length === 0) {
      throw AppError.unauthorized('UNAUTHENTICATED', 'You need to sign in')
    }
    req.user = this.tokens.verifyAccessToken(token)
    next()
  }
}
