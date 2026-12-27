import { container } from 'tsyringe'

// Leaf module: it must not import any feature class, or the @inject(TOKENS.x)
// decorators would run before TOKENS exists (circular ESM import).
export const TOKENS = {
  Config: Symbol('Config'),
  Prisma: Symbol('Prisma'),
  RateLimits: Symbol('RateLimits'),

  PasswordHasher: Symbol('PasswordHasher'),
  TokenService: Symbol('TokenService'),
  AuthCookies: Symbol('AuthCookies'),
  UserRepository: Symbol('UserRepository'),
  RefreshTokenRepository: Symbol('RefreshTokenRepository'),
  AuthService: Symbol('AuthService'),
  AuthController: Symbol('AuthController'),
  AuthGuard: Symbol('AuthGuard'),

  HealthController: Symbol('HealthController'),

  ProductPresenter: Symbol('ProductPresenter'),
  CatalogRepository: Symbol('CatalogRepository'),
  CatalogService: Symbol('CatalogService'),
  CatalogController: Symbol('CatalogController'),

  CartRepository: Symbol('CartRepository'),
  CartService: Symbol('CartService'),
  CartController: Symbol('CartController'),

  WishlistRepository: Symbol('WishlistRepository'),
  WishlistService: Symbol('WishlistService'),
  WishlistController: Symbol('WishlistController'),

  AdminCategoryRepository: Symbol('AdminCategoryRepository'),
  AdminCategoryService: Symbol('AdminCategoryService'),
  AdminCategoryController: Symbol('AdminCategoryController'),
  AdminProductRepository: Symbol('AdminProductRepository'),
  AdminProductService: Symbol('AdminProductService'),
  AdminProductController: Symbol('AdminProductController'),

  AdminOrderService: Symbol('AdminOrderService'),
  AdminOrderController: Symbol('AdminOrderController'),

  EmailSender: Symbol('EmailSender'),
  EmailNotifier: Symbol('EmailNotifier'),

  PaystackGateway: Symbol('PaystackGateway'),
  PaystackSignature: Symbol('PaystackSignature'),
  PaymentService: Symbol('PaymentService'),
  PaystackWebhookController: Symbol('PaystackWebhookController'),

  OrderRepository: Symbol('OrderRepository'),
  OrderPresenter: Symbol('OrderPresenter'),
  OrdersService: Symbol('OrdersService'),
  OrdersController: Symbol('OrdersController'),
  OrderSweeper: Symbol('OrderSweeper'),

  DeliveryPricing: Symbol('DeliveryPricing'),
  CheckoutRepository: Symbol('CheckoutRepository'),
  CheckoutService: Symbol('CheckoutService'),
  CheckoutController: Symbol('CheckoutController'),

  ObjectStorage: Symbol('ObjectStorage'),
  ImageInspector: Symbol('ImageInspector'),

  ErrorMiddleware: Symbol('ErrorMiddleware'),
  NotFoundMiddleware: Symbol('NotFoundMiddleware'),
} as const

export { container }
