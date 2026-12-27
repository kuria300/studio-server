import { inject, injectable } from 'tsyringe'
import { OrderStatus } from '#prisma'
import { TOKENS } from '../../container.js'
import { AppError } from '../../utilities/app-error.js'
import type { Page } from '../../utilities/query-schemas.js'
import type { EmailNotifier } from '../email/email.notifier.js'
import type { OrderPresenter } from '../orders/order.presenter.js'
import type { AdminOrderFilter, OrderRepository } from '../orders/order.repository.js'

type AdminOrder = ReturnType<OrderPresenter['toAdmin']>

// Fulfilment only moves forward: PAID -> SHIPPED -> DELIVERED. Refunds and NEEDS_REVIEW
// orders are handled in the Paystack dashboard.
const TRANSITIONS = {
  [OrderStatus.SHIPPED]: { from: OrderStatus.PAID, stamp: 'shippedAt' },
  [OrderStatus.DELIVERED]: { from: OrderStatus.SHIPPED, stamp: 'deliveredAt' },
} as const

export type AdminTargetStatus = keyof typeof TRANSITIONS

@injectable()
export class AdminOrderService {
  constructor(
    @inject(TOKENS.OrderRepository) private readonly orders: OrderRepository,
    @inject(TOKENS.OrderPresenter) private readonly presenter: OrderPresenter,
    @inject(TOKENS.EmailNotifier) private readonly notifier: EmailNotifier,
  ) {}

  async list(filter: AdminOrderFilter): Promise<Page<AdminOrder>> {
    const [rows, total] = await this.orders.listForAdmin(filter)
    return { items: rows.map((row) => this.presenter.toAdmin(row)), page: filter.page, limit: filter.limit, total }
  }

  async get(id: string) {
    const order = await this.orders.findById(id)
    if (!order) throw AppError.notFound('ORDER_NOT_FOUND', 'Order not found')
    return this.presenter.toAdmin(order)
  }

  async updateStatus(id: string, status: AdminTargetStatus) {
    const order = await this.orders.findById(id)
    if (!order) throw AppError.notFound('ORDER_NOT_FOUND', 'Order not found')

    const transition = TRANSITIONS[status]
    const moved = await this.orders.advance(id, transition.from, status, transition.stamp)
    if (moved.count === 0) {
      throw AppError.conflict(
        'INVALID_STATUS_CHANGE',
        `Only ${transition.from.toLowerCase()} orders can be marked ${status.toLowerCase()} (this one is ${order.status.toLowerCase()})`,
      )
    }
    if (status === OrderStatus.SHIPPED) await this.notifier.afterShipped(id)
    return this.get(id)
  }
}
