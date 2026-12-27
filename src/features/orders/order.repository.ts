import { inject, injectable } from 'tsyringe'
import { OrderStatus, Prisma } from '#prisma'
import type { PrismaClient } from '#prisma'
import { TOKENS } from '../../container.js'

export const orderInclude = {
  items: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.OrderInclude

export type OrderRecord = Prisma.OrderGetPayload<{ include: typeof orderInclude }>

// Statuses in which the customer has paid and the stock is theirs.
export const PAID_STATUSES: OrderStatus[] = [OrderStatus.PAID, OrderStatus.SHIPPED, OrderStatus.DELIVERED]
// Statuses whose reservation was handed back to the shelf.
const RELEASED_STATUSES: OrderStatus[] = [OrderStatus.CANCELLED, OrderStatus.EXPIRED]

export type EmailMarker = 'confirmationEmailSentAt' | 'adminAlertSentAt' | 'shippedEmailSentAt'

export interface AdminOrderFilter {
  status?: OrderStatus
  q?: string
  page: number
  limit: number
}

// Thrown inside a transaction to roll it back when stock cannot be taken again.
class StockGoneError extends Error {}

// Every state change below is a conditional update ("only if the order is still X"). Two workers,
// a webhook and a status poll can all race on the same order: exactly one of them wins the update
// and the others see count 0 and do nothing, so stock is never released or taken twice.
@injectable()
export class OrderRepository {
  constructor(@inject(TOKENS.Prisma) private readonly prisma: PrismaClient) {}

  findById(id: string) {
    return this.prisma.order.findUnique({ where: { id }, include: orderInclude })
  }

  findByReference(paymentReference: string) {
    return this.prisma.order.findUnique({ where: { paymentReference }, include: orderInclude })
  }

  findOwnedByNumber(userId: string, number: string) {
    return this.prisma.order.findFirst({ where: { userId, number }, include: orderInclude })
  }

  findPendingForUser(userId: string) {
    return this.prisma.order.findMany({
      where: { userId, status: OrderStatus.PENDING_PAYMENT },
      include: orderInclude,
    })
  }

  listForUser(userId: string, page: number, limit: number) {
    // Abandoned attempts (cancelled or expired before any payment) are noise in the history.
    const where: Prisma.OrderWhereInput = { userId, status: { notIn: RELEASED_STATUSES } }
    return this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        include: orderInclude,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.order.count({ where }),
    ])
  }

  listForAdmin(filter: AdminOrderFilter) {
    const where: Prisma.OrderWhereInput = {}
    if (filter.status) where.status = filter.status
    if (filter.q) {
      where.OR = [
        { number: { contains: filter.q, mode: 'insensitive' } },
        { email: { contains: filter.q, mode: 'insensitive' } },
        { fullName: { contains: filter.q, mode: 'insensitive' } },
      ]
    }
    return this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        include: orderInclude,
        orderBy: { createdAt: 'desc' },
        skip: (filter.page - 1) * filter.limit,
        take: filter.limit,
      }),
      this.prisma.order.count({ where }),
    ])
  }

  findExpiredPending(now: Date, take: number) {
    return this.prisma.order.findMany({
      where: { status: OrderStatus.PENDING_PAYMENT, reservedUntil: { lt: now } },
      include: orderInclude,
      orderBy: { reservedUntil: 'asc' },
      take,
    })
  }

  findMissingEmail(marker: EmailMarker, statuses: OrderStatus[], since: Date, take: number) {
    return this.prisma.order.findMany({
      where: { status: { in: statuses }, [marker]: null, updatedAt: { gte: since } },
      include: orderInclude,
      orderBy: { updatedAt: 'asc' },
      take,
    })
  }

  markEmailSent(id: string, marker: EmailMarker) {
    return this.prisma.order.updateMany({ where: { id, [marker]: null }, data: { [marker]: new Date() } })
  }

  // PENDING_PAYMENT -> CANCELLED | EXPIRED, handing the reserved stock back. Returns false if
  // the order had already moved on (paid, or released by someone else).
  async releasePending(id: string, to: typeof OrderStatus.CANCELLED | typeof OrderStatus.EXPIRED) {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.order.updateMany({
        where: { id, status: OrderStatus.PENDING_PAYMENT },
        // cancelledAt records when the reservation was released, for both outcomes.
        data: { status: to, cancelledAt: new Date() },
      })
      if (claimed.count === 0) return false
      await this.restock(tx, id)
      return true
    })
  }

  // PENDING_PAYMENT -> PAID. The stock is already reserved; the bought lines leave the bag.
  async markPaidFromPending(id: string, paidAt: Date) {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.order.updateMany({
        where: { id, status: OrderStatus.PENDING_PAYMENT },
        data: { status: OrderStatus.PAID, paidAt },
      })
      if (claimed.count === 0) return false
      await this.removeBoughtLinesFromCart(tx, id)
      return true
    })
  }

  // CANCELLED | EXPIRED -> PAID when a payment lands after the reservation was released. The stock
  // is taken again if every line still has it; otherwise the order goes to NEEDS_REVIEW so an
  // admin can restock or refund. Returns the status the order ended in, or null if it had moved on.
  async markPaidFromReleased(id: string, paidAt: Date): Promise<OrderStatus | null> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.order.updateMany({
          where: { id, status: { in: RELEASED_STATUSES } },
          data: { status: OrderStatus.PAID, paidAt, cancelledAt: null },
        })
        if (claimed.count === 0) return null
        const items = await tx.orderItem.findMany({ where: { orderId: id } })
        for (const item of items) {
          if (!item.variantId) throw new StockGoneError()
          const taken = await tx.productVariant.updateMany({
            where: { id: item.variantId, stock: { gte: item.quantity } },
            data: { stock: { decrement: item.quantity } },
          })
          if (taken.count === 0) throw new StockGoneError()
        }
        await this.removeBoughtLinesFromCart(tx, id)
        return OrderStatus.PAID
      })
    } catch (error) {
      if (!(error instanceof StockGoneError)) throw error
      const flagged = await this.prisma.order.updateMany({
        where: { id, status: { in: RELEASED_STATUSES } },
        data: { status: OrderStatus.NEEDS_REVIEW, paidAt },
      })
      return flagged.count === 1 ? OrderStatus.NEEDS_REVIEW : null
    }
  }

  // Paystack took a payment that does not match the order (wrong amount or currency).
  // Any reserved stock stays reserved until an admin decides.
  markNeedsReview(id: string, paidAt: Date) {
    return this.prisma.order.updateMany({
      where: { id, status: { in: [OrderStatus.PENDING_PAYMENT, ...RELEASED_STATUSES] } },
      data: { status: OrderStatus.NEEDS_REVIEW, paidAt },
    })
  }

  // Admin fulfilment steps: PAID -> SHIPPED -> DELIVERED.
  advance(id: string, from: OrderStatus, to: OrderStatus, stamp: 'shippedAt' | 'deliveredAt') {
    return this.prisma.order.updateMany({ where: { id, status: from }, data: { status: to, [stamp]: new Date() } })
  }

  private async restock(tx: Prisma.TransactionClient, orderId: string) {
    const items = await tx.orderItem.findMany({ where: { orderId, variantId: { not: null } } })
    for (const item of items) {
      // Never pass an undefined id: Prisma drops undefined filters, which would match every variant.
      if (!item.variantId) continue
      await tx.productVariant.updateMany({
        where: { id: item.variantId },
        data: { stock: { increment: item.quantity } },
      })
    }
  }

  private async removeBoughtLinesFromCart(tx: Prisma.TransactionClient, orderId: string) {
    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      select: { userId: true, items: { select: { variantId: true } } },
    })
    const variantIds = order.items.map((item) => item.variantId).filter((id): id is string => id !== null)
    if (variantIds.length === 0) return
    await tx.cartItem.deleteMany({ where: { cart: { userId: order.userId }, variantId: { in: variantIds } } })
  }
}
