import { inject, injectable } from 'tsyringe'
import { OrderStatus } from '#prisma'
import { TOKENS } from '../../container.js'
import type { EmailNotifier } from '../email/email.notifier.js'
import type { OrderRecord, OrderRepository } from '../orders/order.repository.js'
import type { PaystackGateway, PaystackTransaction } from './paystack.client.js'

// Status polls arrive every few seconds while a customer waits on the M-Pesa prompt;
// asking Paystack at most this often per order keeps us far from its rate limits.
const VERIFY_INTERVAL_MS = 4000

export interface ReconcileOptions {
  // When Paystack shows no payment, release a still-pending order with this status.
  releaseIfUnpaid?: typeof OrderStatus.CANCELLED | typeof OrderStatus.EXPIRED
}

// The one place an order becomes PAID. It never trusts the browser or the webhook body: it asks
// Paystack's Verify API and checks the amount and currency against what the order says.
@injectable()
export class PaymentService {
  private readonly lastVerifiedAt = new Map<string, number>()

  constructor(
    @inject(TOKENS.PaystackGateway) private readonly paystack: PaystackGateway,
    @inject(TOKENS.OrderRepository) private readonly orders: OrderRepository,
    @inject(TOKENS.EmailNotifier) private readonly notifier: EmailNotifier,
  ) {}

  // Webhook entry point: Paystack says a charge succeeded for this reference.
  async confirmByReference(reference: string) {
    const order = await this.orders.findByReference(reference)
    if (!order) {
      console.warn(`[payments] webhook for unknown reference ${reference}`)
      return
    }
    // Retries of an event we already applied: nothing to do (the sweeper finishes any emails).
    if (order.status !== OrderStatus.PENDING_PAYMENT && order.status !== OrderStatus.EXPIRED && order.status !== OrderStatus.CANCELLED) {
      return
    }
    await this.reconcile(order)
  }

  // Status-poll entry point: checks a pending order against Paystack, at most every few seconds.
  async refreshIfDue(order: OrderRecord) {
    if (order.status !== OrderStatus.PENDING_PAYMENT) return
    const last = this.lastVerifiedAt.get(order.paymentReference) ?? 0
    if (Date.now() - last < VERIFY_INTERVAL_MS) return
    this.lastVerifiedAt.set(order.paymentReference, Date.now())
    this.forgetOldEntries()
    await this.reconcile(order)
  }

  // Brings the order in line with what Paystack says happened. Safe to call any number of times,
  // from any number of processes: every state change is conditional on the order's current status.
  async reconcile(order: OrderRecord, options: ReconcileOptions = {}) {
    const transaction = await this.paystack.verify(order.paymentReference)

    if (transaction?.status === 'success') {
      await this.applySuccessfulPayment(order, transaction)
      return
    }
    if (order.status !== OrderStatus.PENDING_PAYMENT) return

    // A declined or cancelled M-Pesa prompt: free the stock now so the customer can try again.
    if (transaction?.status === 'failed') {
      await this.orders.releasePending(order.id, OrderStatus.CANCELLED)
      return
    }
    if (options.releaseIfUnpaid) {
      await this.orders.releasePending(order.id, options.releaseIfUnpaid)
    }
  }

  private async applySuccessfulPayment(order: OrderRecord, transaction: PaystackTransaction) {
    const paidAt = transaction.paid_at ? new Date(transaction.paid_at) : new Date()
    const expectedCents = order.total * 100

    if (transaction.amount !== expectedCents || transaction.currency !== order.currency) {
      console.error(
        `[payments] ${order.number}: Paystack shows ${transaction.amount} ${transaction.currency}, ` +
          `order expects ${expectedCents} ${order.currency}. Flagged for review.`,
      )
      const flagged = await this.orders.markNeedsReview(order.id, paidAt)
      if (flagged.count === 1) await this.notifier.afterPayment(order.id)
      return
    }

    let changed = false
    if (order.status === OrderStatus.PENDING_PAYMENT) {
      changed = await this.orders.markPaidFromPending(order.id, paidAt)
    } else if (order.status === OrderStatus.EXPIRED || order.status === OrderStatus.CANCELLED) {
      const outcome = await this.orders.markPaidFromReleased(order.id, paidAt)
      changed = outcome !== null
      if (outcome === OrderStatus.NEEDS_REVIEW) {
        console.error(`[payments] ${order.number}: paid after its reservation ended and the stock is gone. Flagged for review.`)
      }
    }
    if (changed) await this.notifier.afterPayment(order.id)
  }

  private forgetOldEntries() {
    if (this.lastVerifiedAt.size < 1000) return
    const cutoff = Date.now() - 60_000
    for (const [reference, at] of this.lastVerifiedAt) {
      if (at < cutoff) this.lastVerifiedAt.delete(reference)
    }
  }
}
