import type { CookieOptions, Response } from 'express'
import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import type { AppConfig } from '../../utilities/config.js'
import { ACCESS_TOKEN_TTL_SECONDS, REFRESH_TOKEN_TTL_MS } from './token.service.js'

export const ACCESS_COOKIE = 'access_token'
export const REFRESH_COOKIE = 'refresh_token'
const REFRESH_COOKIE_PATH = '/api/v1/auth'

@injectable()
export class AuthCookies {
  constructor(@inject(TOKENS.Config) private readonly config: AppConfig) {}

  set(res: Response, tokens: { accessToken: string; refreshToken: string }) {
    res.cookie(ACCESS_COOKIE, tokens.accessToken, {
      ...this.base('/'),
      maxAge: ACCESS_TOKEN_TTL_SECONDS * 1000,
    })
    res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
      ...this.base(REFRESH_COOKIE_PATH),
      maxAge: REFRESH_TOKEN_TTL_MS,
    })
  }

  clear(res: Response) {
    res.clearCookie(ACCESS_COOKIE, this.base('/'))
    res.clearCookie(REFRESH_COOKIE, this.base(REFRESH_COOKIE_PATH))
  }

  private base(path: string): CookieOptions {
    return {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.isProduction,
      path,
    }
  }
}
