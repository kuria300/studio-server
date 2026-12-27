import { inject, injectable } from 'tsyringe'
import { OrderStatus } from '#prisma'
import { TOKENS } from '../../container.js'
import type { AppConfig } from '../../utilities/config.js'
import type { EmailNotifier } from '../email/email.notifier.js'
import type { PaymentService } from '../payments/payment.service.js'
import type { OrderRepository } from './order.repository.js'

const INTERVAL_MS = 60_000
const EXPIRY_BATCH = 25

// The safety net that runs every minute in each API process:
// 1. Pending orders past reserved_until: ask Paystack once more, then mark them paid or expired
//    (expired hands the stock back).
// 2. Emails that failed or were skipped: try them again.
// Running in several processes at once is safe: every change is conditional (see OrderRepository),
// and Resend's idempotency key drops a duplicate email.
@injectable()
export class OrderSweeper {
  private timer: NodeJS.Timeout | undefined
  private running = false

  constructor(
    @inject(TOKENS.Config) private readonly config: AppConfig,
    @inject(TOKENS.OrderRepository) private readonly orders: OrderRepository,
    @inject(TOKENS.PaymentService) private readonly payments: PaymentService,
    @inject(TOKENS.EmailNotifier) private readonly notifier: EmailNotifier,
  ) {}

  start() {
    if (this.timer) return
    this.timer = setInterval(() => void this.run(), INTERVAL_MS)
    // Do not keep the process alive just for the sweeper.
    this.timer.unref()
  }

  stop() {
    clearInterval(this.timer)
    this.timer = undefined
  }

  async run() {
    if (this.running) return
    this.running = true
    try {
      await this.expireReservations()
      await this.notifier.retryUnsent()
    } catch (error) {
      console.error('[sweeper] run failed', error)
    } finally {
      this.running = false
    }
  }

  private async expireReservations() {
    const expired = await this.orders.findExpiredPending(new Date(), EXPIRY_BATCH)
    for (const order of expired) {
      try {
        if (this.config.paymentsConfigured) {
          await this.payments.reconcile(order, { releaseIfUnpaid: OrderStatus.EXPIRED })
        } else {
          // Without Paystack keys nothing could have been charged.
          await this.orders.releasePending(order.id, OrderStatus.EXPIRED)
        }
      } catch (error) {
        // Paystack unreachable: keep the stock held and try again next minute rather than
        // releasing stock that may have just been paid for.
        console.error(`[sweeper] could not settle ${order.number}; retrying next run`, error instanceof Error ? error.message : error)
      }
    }
  }
}
