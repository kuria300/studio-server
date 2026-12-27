import { Router } from 'express'
import { container, TOKENS } from '../../container.js'
import type { AuthGuard } from '../../middleware/auth-guard.js'
import { Validate } from '../../middleware/validate.js'
import type { OrdersController } from './orders.controller.js'
import { orderListQuerySchema, orderNumberParamsSchema } from './orders.schemas.js'

export class OrdersRoutes {
  build() {
    const controller = container.resolve<OrdersController>(TOKENS.OrdersController)
    const router = Router()

    router.use(container.resolve<AuthGuard>(TOKENS.AuthGuard).handle)
    router.get('/', new Validate({ query: orderListQuerySchema }).handle, controller.list)
    router.get('/:number', new Validate({ params: orderNumberParamsSchema }).handle, controller.get)
    return router
  }
}
