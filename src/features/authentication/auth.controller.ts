import type { Request, Response } from 'express'
import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import { Validate } from '../../middleware/validate.js'
import { CurrentUser } from '../../utilities/current-user.js'
import { REFRESH_COOKIE } from './auth.cookies.js'
import type { AuthCookies } from './auth.cookies.js'
import { loginSchema, registerSchema } from './auth.schemas.js'
import type { AuthService } from './auth.service.js'

@injectable()
export class AuthController {
  constructor(
    @inject(TOKENS.AuthService) private readonly auth: AuthService,
    @inject(TOKENS.AuthCookies) private readonly cookies: AuthCookies,
  ) {}

  register = async (req: Request, res: Response) => {
    const session = await this.auth.register(Validate.body(req, registerSchema))
    this.cookies.set(res, session)
    res.status(201).json({ user: session.user })
  }

  login = async (req: Request, res: Response) => {
    const session = await this.auth.login(Validate.body(req, loginSchema))
    this.cookies.set(res, session)
    res.status(200).json({ user: session.user })
  }

  refresh = async (req: Request, res: Response) => {
    const session = await this.auth.refresh(this.readRefreshCookie(req))
    this.cookies.set(res, session)
    res.status(200).json({ user: session.user })
  }

  logout = async (req: Request, res: Response) => {
    await this.auth.logout(this.readRefreshCookie(req))
    this.cookies.clear(res)
    res.status(204).end()
  }

  me = async (req: Request, res: Response) => {
    res.status(200).json({ user: await this.auth.me(CurrentUser.of(req).id) })
  }

  private readRefreshCookie(req: Request): string | undefined {
    const value: unknown = req.cookies?.[REFRESH_COOKIE]
    return typeof value === 'string' && value.length > 0 ? value : undefined
  }
}
