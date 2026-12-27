import { z } from 'zod'

// Empty strings in .env mean "not set", so optional values can be left blank.
const optionalString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().optional(),
)
const optionalInt = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.coerce.number().int().min(0).optional(),
)

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  CORS_ORIGIN: z.string().min(1, 'CORS_ORIGIN is required'),
  // How many proxies sit in front of the API (load balancer, Caddy). "false" when it faces clients directly.
  TRUST_PROXY: z
    .string()
    .trim()
    .default('false')
    .transform((value): boolean | number | string => {
      if (value === 'true') return true
      if (value === 'false') return false
      return /^\d+$/.test(value) ? Number(value) : value
    }),
  // Requests per IP + email per 15 minutes on login/register/refresh, and per IP per minute elsewhere.
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),
  API_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(300),
  CHECKOUT_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),

  // Where card customers return after paying, and the links inside emails. Defaults to CORS_ORIGIN.
  PUBLIC_SITE_URL: optionalString.pipe(z.url().optional()),

  // Paystack (Dashboard > Settings > API Keys & Webhooks). Checkout answers 503 until the secret key is set.
  PAYSTACK_SECRET_KEY: optionalString.pipe(
    z.string().regex(/^sk_(test|live)_/, 'PAYSTACK_SECRET_KEY must start with sk_test_ or sk_live_').optional(),
  ),
  // Signs the Paystack-Signature webhook header (Developers > API configuration). Starts with whsec_.
  // Without it, webhooks are checked with the legacy x-paystack-signature header instead.
  PAYSTACK_WEBHOOK_SECRET: optionalString,

  // Resend. Emails are skipped (and retried later) while RESEND_API_KEY is empty.
  RESEND_API_KEY: optionalString,
  // "Studio Apparel <orders@yourdomain.co.ke>". The domain must be verified in Resend.
  EMAIL_FROM: optionalString,
  // Inbox that receives the "new order" and "needs review" alerts.
  ADMIN_ORDER_EMAIL: optionalString.pipe(z.email().optional()),

  // Delivery pricing in whole KSh. Checkout refuses standard delivery under the threshold
  // until STANDARD_DELIVERY_FEE is set: the shop owner has not chosen that fee yet.
  STANDARD_DELIVERY_FEE: optionalInt,
  FREE_DELIVERY_THRESHOLD: z.coerce.number().int().min(0).default(7500),
  NEXT_DAY_DELIVERY_FEE: z.coerce.number().int().min(0).default(2000),

  // S3-compatible object storage (MinIO locally) for admin photo uploads. Uploads answer 503 until
  // the bucket, keys and public URL are set. S3_ENDPOINT is only for non-AWS servers such as MinIO.
  S3_ENDPOINT: optionalString.pipe(z.url().optional()),
  S3_REGION: z.string().trim().min(1).default('us-east-1'),
  S3_BUCKET: optionalString,
  S3_ACCESS_KEY_ID: optionalString,
  S3_SECRET_ACCESS_KEY: optionalString,
  // Where browsers load the bucket's files, e.g. http://127.0.0.1:9000/studio.
  S3_PUBLIC_URL: optionalString.pipe(z.url().optional()),
})

// Validated once at startup so a missing secret fails fast instead of on the first login.
export class AppConfig {
  readonly nodeEnv: 'development' | 'production' | 'test'
  readonly jwtAccessSecret: string
  readonly corsOrigin: string
  readonly trustProxy: boolean | number | string
  readonly authRateLimitMax: number
  readonly apiRateLimitMax: number
  readonly checkoutRateLimitMax: number
  readonly publicSiteUrl: string
  readonly paystackSecretKey: string | undefined
  readonly paystackWebhookSecret: string | undefined
  readonly resendApiKey: string | undefined
  readonly emailFrom: string | undefined
  readonly adminOrderEmail: string | undefined
  readonly standardDeliveryFee: number | undefined
  readonly freeDeliveryThreshold: number
  readonly nextDayDeliveryFee: number
  readonly s3Endpoint: string | undefined
  readonly s3Region: string
  readonly s3Bucket: string | undefined
  readonly s3AccessKeyId: string | undefined
  readonly s3SecretAccessKey: string | undefined
  readonly s3PublicUrl: string | undefined

  constructor(env: NodeJS.ProcessEnv = process.env) {
    const result = envSchema.safeParse(env)
    if (!result.success) {
      const problems = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      throw new Error(`Invalid environment configuration:\n  ${problems.join('\n  ')}`)
    }
    this.nodeEnv = result.data.NODE_ENV
    this.jwtAccessSecret = result.data.JWT_ACCESS_SECRET
    this.corsOrigin = result.data.CORS_ORIGIN
    this.trustProxy = result.data.TRUST_PROXY
    this.authRateLimitMax = result.data.AUTH_RATE_LIMIT_MAX
    this.apiRateLimitMax = result.data.API_RATE_LIMIT_MAX
    this.checkoutRateLimitMax = result.data.CHECKOUT_RATE_LIMIT_MAX
    this.publicSiteUrl = (result.data.PUBLIC_SITE_URL ?? result.data.CORS_ORIGIN).replace(/\/$/, '')
    this.paystackSecretKey = result.data.PAYSTACK_SECRET_KEY
    this.paystackWebhookSecret = result.data.PAYSTACK_WEBHOOK_SECRET
    this.resendApiKey = result.data.RESEND_API_KEY
    this.emailFrom = result.data.EMAIL_FROM
    this.adminOrderEmail = result.data.ADMIN_ORDER_EMAIL
    this.standardDeliveryFee = result.data.STANDARD_DELIVERY_FEE
    this.freeDeliveryThreshold = result.data.FREE_DELIVERY_THRESHOLD
    this.nextDayDeliveryFee = result.data.NEXT_DAY_DELIVERY_FEE
    this.s3Endpoint = result.data.S3_ENDPOINT
    this.s3Region = result.data.S3_REGION
    this.s3Bucket = result.data.S3_BUCKET
    this.s3AccessKeyId = result.data.S3_ACCESS_KEY_ID
    this.s3SecretAccessKey = result.data.S3_SECRET_ACCESS_KEY
    this.s3PublicUrl = result.data.S3_PUBLIC_URL?.replace(/\/+$/, '')
  }

  get paymentsConfigured() {
    return Boolean(this.paystackSecretKey)
  }

  get emailConfigured() {
    return Boolean(this.resendApiKey && this.emailFrom)
  }

  get storageConfigured() {
    return Boolean(this.s3Bucket && this.s3AccessKeyId && this.s3SecretAccessKey && this.s3PublicUrl)
  }

  get isProduction() {
    return this.nodeEnv === 'production'
  }
}
