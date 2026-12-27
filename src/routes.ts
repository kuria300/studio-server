import { Router } from 'express'
import { AdminRoutes } from './features/admin/admin.routes.js'
import { AuthRoutes } from './features/authentication/auth.routes.js'
import { CartRoutes } from './features/cart/cart.routes.js'
import { CatalogRoutes } from './features/catalog/catalog.routes.js'
import { CheckoutRoutes } from './features/checkout/checkout.routes.js'
import { OrdersRoutes } from './features/orders/orders.routes.js'
import { HealthRoutes } from './features/health/health.controller.js'
import { WishlistRoutes } from './features/wishlist/wishlist.controller.js'

// Everything mounted here lives under /api/v1.
export class ApiRoutes {
  build() {
    const router = Router()
    router.use('/health', new HealthRoutes().build())
    router.use('/auth', new AuthRoutes().build())
    router.use('/cart', new CartRoutes().build())
    router.use('/wishlist', new WishlistRoutes().build())
    router.use('/checkout', new CheckoutRoutes().build())
    router.use('/orders', new OrdersRoutes().build())
    router.use('/admin', new AdminRoutes().build())
    router.use('/', new CatalogRoutes().build())
    return router
  }
}
