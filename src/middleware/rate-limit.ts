import type { NextFunction, Request, RequestHandler, Response } from 'express'
import { ipKeyGenerator, rateLimit, type Options } from 'express-rate-limit'
import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../container.js'
import { AppError } from '../utilities/app-error.js'
import type { AppConfig } from '../utilities/config.js'

const FIFTEEN_MINUTES = 15 * 60 * 1000
const ONE_MINUTE = 60 * 1000

@injectable()
export class RateLimits {
  readonly auth: RequestHandler
  readonly api: RequestHandler
  readonly checkout: RequestHandler

  constructor(@inject(TOKENS.Config) config: AppConfig) {
    this.auth = rateLimit({
      windowMs: FIFTEEN_MINUTES,
      limit: config.authRateLimitMax,
      keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? 'unknown')}|${RateLimits.emailOf(req)}`,
      handler: RateLimits.reject('Too many sign-in attempts. Try again later.'),
      standardHeaders: 'draft-8',
      legacyHeaders: false,
    })
    this.api = rateLimit({
      windowMs: ONE_MINUTE,
      limit: config.apiRateLimitMax,
      handler: RateLimits.reject('Too many requests. Slow down and try again shortly.'),
      standardHeaders: 'draft-8',
      legacyHeaders: false,
    })
    this.checkout = rateLimit({
      windowMs: FIFTEEN_MINUTES,
      limit: config.checkoutRateLimitMax,
      keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip ?? 'unknown'),
      handler: RateLimits.reject('Too many checkout attempts. Wait a few minutes and try again.'),
      standardHeaders: 'draft-8',
      legacyHeaders: false,
    })
  }

  private static emailOf(req: Request): string {
    const body: unknown = req.body
    if (typeof body === 'object' && body !== null && 'email' in body && typeof body.email === 'string') {
      return body.email.trim().toLowerCase().slice(0, 254)
    }
    return '-'
  }

  private static reject(message: string): Options['handler'] {
    return (_req: Request, res: Response, next: NextFunction, options: Options) => {
      res.setHeader('Retry-After', Math.ceil(options.windowMs / 1000))
      next(new AppError(429, 'RATE_LIMITED', message))
    }
  }
}
