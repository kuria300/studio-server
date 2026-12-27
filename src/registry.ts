import { container, TOKENS } from './container.js'
import { prisma } from './libraries/prisma.js'
import { AuthGuard } from './middleware/auth-guard.js'
import { ErrorMiddleware } from './middleware/error-handler.js'
import { NotFoundMiddleware } from './middleware/not-found.js'
import { AppConfig } from './utilities/config.js'
import { RateLimits } from './middleware/rate-limit.js'
import { AuthController } from './features/authentication/auth.controller.js'
import { AuthCookies } from './features/authentication/auth.cookies.js'
import { AuthService } from './features/authentication/auth.service.js'
import { PasswordHasher } from './features/authentication/password.hasher.js'
import { RefreshTokenRepository } from './features/authentication/refresh-token.repository.js'
import { TokenService } from './features/authentication/token.service.js'
import { UserRepository } from './features/authentication/user.repository.js'
import { HealthController } from './features/health/health.controller.js'
import { CatalogController } from './features/catalog/catalog.controller.js'
import { CatalogRepository } from './features/catalog/catalog.repository.js'
import { CatalogService } from './features/catalog/catalog.service.js'
import { ProductPresenter } from './features/catalog/product.presenter.js'
import { CartController } from './features/cart/cart.controller.js'
import { CartRepository } from './features/cart/cart.repository.js'
import { CartService } from './features/cart/cart.service.js'
import { WishlistController } from './features/wishlist/wishlist.controller.js'
import { WishlistRepository } from './features/wishlist/wishlist.repository.js'
import { WishlistService } from './features/wishlist/wishlist.service.js'
import { AdminCategoryController } from './features/admin/admin-category.controller.js'
import { AdminCategoryRepository } from './features/admin/admin-category.repository.js'
import { AdminCategoryService } from './features/admin/admin-category.service.js'
import { AdminProductController } from './features/admin/admin-product.controller.js'
import { AdminProductRepository } from './features/admin/admin-product.repository.js'
import { AdminProductService } from './features/admin/admin-product.service.js'
import { AdminOrderController } from './features/admin/admin-order.controller.js'
import { AdminOrderService } from './features/admin/admin-order.service.js'
import { EmailNotifier } from './features/email/email.notifier.js'
import { ResendClient } from './features/email/resend.client.js'
import { PaymentService } from './features/payments/payment.service.js'
import { PaystackClient } from './features/payments/paystack.client.js'
import { ImageInspector } from './features/storage/image-inspector.js'
import { S3Storage } from './features/storage/object-storage.js'
import { PaystackSignature } from './features/payments/paystack.signature.js'
import { PaystackWebhookController } from './features/payments/paystack-webhook.controller.js'
import { OrderPresenter } from './features/orders/order.presenter.js'
import { OrderRepository } from './features/orders/order.repository.js'
import { OrderSweeper } from './features/orders/order.sweeper.js'
import { OrdersController } from './features/orders/orders.controller.js'
import { OrdersService } from './features/orders/orders.service.js'
import { CheckoutController } from './features/checkout/checkout.controller.js'
import { CheckoutRepository } from './features/checkout/checkout.repository.js'
import { CheckoutService } from './features/checkout/checkout.service.js'
import { DeliveryPricing } from './features/checkout/delivery.pricing.js'

// Composition root: the only module that imports every class and binds it to its token.
export class DependencyRegistry {
  private static registered = false

  static register() {
    if (DependencyRegistry.registered) return
    DependencyRegistry.registered = true

    container.register(TOKENS.Config, { useValue: new AppConfig() })
    container.register(TOKENS.Prisma, { useValue: prisma })
    container.registerSingleton(TOKENS.RateLimits, RateLimits)

    container.registerSingleton(TOKENS.PasswordHasher, PasswordHasher)
    container.registerSingleton(TOKENS.TokenService, TokenService)
    container.registerSingleton(TOKENS.AuthCookies, AuthCookies)
    container.registerSingleton(TOKENS.UserRepository, UserRepository)
    container.registerSingleton(TOKENS.RefreshTokenRepository, RefreshTokenRepository)
    container.registerSingleton(TOKENS.AuthService, AuthService)
    container.registerSingleton(TOKENS.AuthController, AuthController)
    container.registerSingleton(TOKENS.AuthGuard, AuthGuard)

    container.registerSingleton(TOKENS.HealthController, HealthController)

    container.registerSingleton(TOKENS.ProductPresenter, ProductPresenter)
    container.registerSingleton(TOKENS.CatalogRepository, CatalogRepository)
    container.registerSingleton(TOKENS.CatalogService, CatalogService)
    container.registerSingleton(TOKENS.CatalogController, CatalogController)

    container.registerSingleton(TOKENS.CartRepository, CartRepository)
    container.registerSingleton(TOKENS.CartService, CartService)
    container.registerSingleton(TOKENS.CartController, CartController)

    container.registerSingleton(TOKENS.WishlistRepository, WishlistRepository)
    container.registerSingleton(TOKENS.WishlistService, WishlistService)
    container.registerSingleton(TOKENS.WishlistController, WishlistController)

    container.registerSingleton(TOKENS.AdminCategoryRepository, AdminCategoryRepository)
    container.registerSingleton(TOKENS.AdminCategoryService, AdminCategoryService)
    container.registerSingleton(TOKENS.AdminCategoryController, AdminCategoryController)
    container.registerSingleton(TOKENS.AdminProductRepository, AdminProductRepository)
    container.registerSingleton(TOKENS.AdminProductService, AdminProductService)
    container.registerSingleton(TOKENS.AdminProductController, AdminProductController)

    container.registerSingleton(TOKENS.AdminOrderService, AdminOrderService)
    container.registerSingleton(TOKENS.AdminOrderController, AdminOrderController)

    // EmailSender and PaystackGateway are the outside-world seams; tests register fakes over them.
    container.registerSingleton(TOKENS.EmailSender, ResendClient)
    container.registerSingleton(TOKENS.EmailNotifier, EmailNotifier)

    container.registerSingleton(TOKENS.PaystackGateway, PaystackClient)
    // ObjectStorage is the third outside-world seam (S3 / MinIO); tests register a fake over it.
    container.registerSingleton(TOKENS.ObjectStorage, S3Storage)
    container.registerSingleton(TOKENS.ImageInspector, ImageInspector)
    container.registerSingleton(TOKENS.PaystackSignature, PaystackSignature)
    container.registerSingleton(TOKENS.PaymentService, PaymentService)
    container.registerSingleton(TOKENS.PaystackWebhookController, PaystackWebhookController)

    container.registerSingleton(TOKENS.OrderRepository, OrderRepository)
    container.registerSingleton(TOKENS.OrderPresenter, OrderPresenter)
    container.registerSingleton(TOKENS.OrdersService, OrdersService)
    container.registerSingleton(TOKENS.OrdersController, OrdersController)
    container.registerSingleton(TOKENS.OrderSweeper, OrderSweeper)

    container.registerSingleton(TOKENS.DeliveryPricing, DeliveryPricing)
    container.registerSingleton(TOKENS.CheckoutRepository, CheckoutRepository)
    container.registerSingleton(TOKENS.CheckoutService, CheckoutService)
    container.registerSingleton(TOKENS.CheckoutController, CheckoutController)

    container.registerSingleton(TOKENS.ErrorMiddleware, ErrorMiddleware)
    container.registerSingleton(TOKENS.NotFoundMiddleware, NotFoundMiddleware)
  }
}
