import { inject, injectable } from 'tsyringe'
import { OrderStatus } from '#prisma'
import { TOKENS } from '../../container.js'
import type { EmailNotifier } from '../email/email.notifier.js'
import type { OrderRecord, OrderRepository } from '../orders/order.repository.js'
import type { PaystackGateway, PaystackTransaction } from './paystack.client.js'

const VERIFY_INTERVAL_MS = 4000

export interface ReconcileOptions {
  releaseIfUnpaid?: typeof OrderStatus.CANCELLED | typeof OrderStatus.EXPIRED
}

@injectable()
export class PaymentService {
  private readonly lastVerifiedAt = new Map<string, number>()

  constructor(
    @inject(TOKENS.PaystackGateway) private readonly paystack: PaystackGateway,
    @inject(TOKENS.OrderRepository) private readonly orders: OrderRepository,
    @inject(TOKENS.EmailNotifier) private readonly notifier: EmailNotifier,
  ) {}

  async confirmByReference(reference: string) {
    const order = await this.orders.findByReference(reference)
    if (!order) {
      console.warn(`[payments] webhook for unknown reference ${reference}`)
      return
    }
    if (order.status !== OrderStatus.PENDING_PAYMENT && order.status !== OrderStatus.EXPIRED && order.status !== OrderStatus.CANCELLED) {
      return
    }
    await this.reconcile(order)
  }

  async refreshIfDue(order: OrderRecord) {
    if (order.status !== OrderStatus.PENDING_PAYMENT) return
    const last = this.lastVerifiedAt.get(order.paymentReference) ?? 0
    if (Date.now() - last < VERIFY_INTERVAL_MS) return
    this.lastVerifiedAt.set(order.paymentReference, Date.now())
    this.forgetOldEntries()
    await this.reconcile(order)
  }

  async reconcile(order: OrderRecord, options: ReconcileOptions = {}) {
    const transaction = await this.paystack.verify(order.paymentReference)

    if (transaction?.status === 'success') {
      await this.applySuccessfulPayment(order, transaction)
      return
    }
    if (order.status !== OrderStatus.PENDING_PAYMENT) return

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
