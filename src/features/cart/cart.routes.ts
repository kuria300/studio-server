import { Router } from 'express'
import { container, TOKENS } from '../../container.js'
import type { AuthGuard } from '../../middleware/auth-guard.js'
import { Validate } from '../../middleware/validate.js'
import type { CartController } from './cart.controller.js'
import { addCartItemSchema, cartItemParamsSchema, mergeCartSchema, updateCartItemSchema } from './cart.schemas.js'

export class CartRoutes {
  build() {
    const controller = container.resolve<CartController>(TOKENS.CartController)
    const router = Router()

    router.use(container.resolve<AuthGuard>(TOKENS.AuthGuard).handle)
    router.get('/', controller.get)
    router.post('/items', new Validate({ body: addCartItemSchema }).handle, controller.add)
    router.patch(
      '/items/:id',
      new Validate({ params: cartItemParamsSchema, body: updateCartItemSchema }).handle,
      controller.update,
    )
    router.delete('/items/:id', new Validate({ params: cartItemParamsSchema }).handle, controller.remove)
    router.post('/merge', new Validate({ body: mergeCartSchema }).handle, controller.merge)

    return router
  }
}
