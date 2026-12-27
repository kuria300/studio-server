import { inject, injectable } from 'tsyringe'
import { OrderStatus, Prisma } from '#prisma'
import type { PrismaClient } from '#prisma'
import { TOKENS } from '../../container.js'

export const orderInclude = {
  items: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.OrderInclude

export type OrderRecord = Prisma.OrderGetPayload<{ include: typeof orderInclude }>

export const PAID_STATUSES: OrderStatus[] = [OrderStatus.PAID, OrderStatus.SHIPPED, OrderStatus.DELIVERED]
const RELEASED_STATUSES: OrderStatus[] = [OrderStatus.CANCELLED, OrderStatus.EXPIRED]

export type EmailMarker = 'confirmationEmailSentAt' | 'adminAlertSentAt' | 'shippedEmailSentAt'

export interface AdminOrderFilter {
  status?: OrderStatus
  q?: string
  page: number
  limit: number
}

class StockGoneError extends Error {}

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

  async releasePending(id: string, to: typeof OrderStatus.CANCELLED | typeof OrderStatus.EXPIRED) {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.order.updateMany({
        where: { id, status: OrderStatus.PENDING_PAYMENT },
        data: { status: to, cancelledAt: new Date() },
      })
      if (claimed.count === 0) return false
      await this.restock(tx, id)
      return true
    })
  }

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

  markNeedsReview(id: string, paidAt: Date) {
    return this.prisma.order.updateMany({
      where: { id, status: { in: [OrderStatus.PENDING_PAYMENT, ...RELEASED_STATUSES] } },
      data: { status: OrderStatus.NEEDS_REVIEW, paidAt },
    })
  }

  advance(id: string, from: OrderStatus, to: OrderStatus, stamp: 'shippedAt' | 'deliveredAt') {
    return this.prisma.order.updateMany({ where: { id, status: from }, data: { status: to, [stamp]: new Date() } })
  }

  private async restock(tx: Prisma.TransactionClient, orderId: string) {
    const items = await tx.orderItem.findMany({ where: { orderId, variantId: { not: null } } })
    for (const item of items) {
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
