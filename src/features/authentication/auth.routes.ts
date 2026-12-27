import { Router } from 'express'
import { container, TOKENS } from '../../container.js'
import type { AuthGuard } from '../../middleware/auth-guard.js'
import type { RateLimits } from '../../middleware/rate-limit.js'
import { Validate } from '../../middleware/validate.js'
import type { AuthController } from './auth.controller.js'
import { loginSchema, registerSchema } from './auth.schemas.js'

export class AuthRoutes {
  build() {
    const controller = container.resolve<AuthController>(TOKENS.AuthController)
    const authGuard = container.resolve<AuthGuard>(TOKENS.AuthGuard)
    const { auth: limitAuth } = container.resolve<RateLimits>(TOKENS.RateLimits)
    const router = Router()

    router.post('/register', limitAuth, new Validate({ body: registerSchema }).handle, controller.register)
    router.post('/login', limitAuth, new Validate({ body: loginSchema }).handle, controller.login)
    router.post('/refresh', limitAuth, controller.refresh)
    router.post('/logout', controller.logout)
    router.get('/me', authGuard.handle, controller.me)

    return router
  }
}
