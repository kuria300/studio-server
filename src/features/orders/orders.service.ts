import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import { AppError } from '../../utilities/app-error.js'
import type { AppConfig } from '../../utilities/config.js'
import type { Page } from '../../utilities/query-schemas.js'
import type { PaymentService } from '../payments/payment.service.js'
import type { OrderPresenter } from './order.presenter.js'
import type { OrderRepository } from './order.repository.js'

type CustomerOrder = ReturnType<OrderPresenter['toCustomer']>

@injectable()
export class OrdersService {
  constructor(
    @inject(TOKENS.Config) private readonly config: AppConfig,
    @inject(TOKENS.OrderRepository) private readonly orders: OrderRepository,
    @inject(TOKENS.OrderPresenter) private readonly presenter: OrderPresenter,
    @inject(TOKENS.PaymentService) private readonly payments: PaymentService,
  ) {}

  async list(userId: string, page: number, limit: number): Promise<Page<CustomerOrder>> {
    const [rows, total] = await this.orders.listForUser(userId, page, limit)
    return { items: rows.map((row) => this.presenter.toCustomer(row)), page, limit, total }
  }

  // Also what the checkout page polls while the customer pays: a pending order is checked
  // with Paystack first, so the page sees PAID even if the webhook has not arrived.
  async get(userId: string, number: string) {
    const order = await this.orders.findOwnedByNumber(userId, number)
    if (!order) throw AppError.notFound('ORDER_NOT_FOUND', 'Order not found')

    if (order.status === 'PENDING_PAYMENT' && this.config.paymentsConfigured) {
      try {
        await this.payments.refreshIfDue(order)
      } catch (error) {
        // Paystack unreachable: answer with what we know; the next poll tries again.
        console.error(`[orders] could not check ${order.number} with Paystack`, error instanceof Error ? error.message : error)
      }
      const fresh = await this.orders.findOwnedByNumber(userId, number)
      if (fresh) return this.presenter.toCustomer(fresh)
    }
    return this.presenter.toCustomer(order)
  }
}
