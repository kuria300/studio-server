import { Router } from 'express'
import { container, TOKENS } from '../../container.js'
import type { AuthGuard } from '../../middleware/auth-guard.js'
import type { RateLimits } from '../../middleware/rate-limit.js'
import { Validate } from '../../middleware/validate.js'
import type { CheckoutController } from './checkout.controller.js'
import { startCheckoutSchema } from './checkout.schemas.js'

export class CheckoutRoutes {
  build() {
    const controller = container.resolve<CheckoutController>(TOKENS.CheckoutController)
    const rateLimits = container.resolve<RateLimits>(TOKENS.RateLimits)
    const router = Router()

    // Public: the bag shows the delivery rule to guests too.
    router.get('/options', controller.options)
    router.post(
      '/',
      container.resolve<AuthGuard>(TOKENS.AuthGuard).handle,
      rateLimits.checkout,
      new Validate({ body: startCheckoutSchema }).handle,
      controller.start,
    )
    return router
  }
}
