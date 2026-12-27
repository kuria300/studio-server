import cookieParser from 'cookie-parser'
import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import { container, TOKENS } from './container.js'
import type { ErrorMiddleware } from './middleware/error-handler.js'
import type { NotFoundMiddleware } from './middleware/not-found.js'
import type { RateLimits } from './middleware/rate-limit.js'
import type { PaystackWebhookController } from './features/payments/paystack-webhook.controller.js'
import { DependencyRegistry } from './registry.js'
import { ApiRoutes } from './routes.js'
import type { AppConfig } from './utilities/config.js'

export class App {
  build() {
    DependencyRegistry.register()
    const config = container.resolve<AppConfig>(TOKENS.Config)

    const rateLimits = container.resolve<RateLimits>(TOKENS.RateLimits)

    const app = express()
    // Real client IPs (for rate limits and logs) when a load balancer or reverse proxy sits in front.
    app.set('trust proxy', config.trustProxy)
    app.disable('x-powered-by')
    app.use(helmet())
    app.use(cors({ origin: config.corsOrigin, credentials: true }))
    // Before express.json: the signature covers the raw bytes. Outside the API rate limiter because
    // Paystack retries on its own schedule, and every request is signature-checked.
    app.post(
      '/api/v1/payments/paystack/webhook',
      express.raw({ type: 'application/json', limit: '100kb' }),
      container.resolve<PaystackWebhookController>(TOKENS.PaystackWebhookController).handle,
    )
    // The API takes no uploads: small bodies keep a flood of large requests from exhausting memory.
    app.use(express.json({ limit: '100kb' }))
    app.use(express.urlencoded({ extended: true, limit: '100kb' }))
    app.use(cookieParser())

    app.use('/api/v1', rateLimits.api, new ApiRoutes().build())

    app.use(container.resolve<NotFoundMiddleware>(TOKENS.NotFoundMiddleware).handle)
    app.use(container.resolve<ErrorMiddleware>(TOKENS.ErrorMiddleware).handle)

    return app
  }
}
