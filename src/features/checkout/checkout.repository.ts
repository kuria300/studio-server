import { randomBytes } from 'node:crypto'
import { inject, injectable } from 'tsyringe'
import type { DeliveryOption, PaymentMethod, PrismaClient } from '#prisma'
import { TOKENS } from '../../container.js'
import { AppError } from '../../utilities/app-error.js'
import { orderInclude } from '../orders/order.repository.js'

export interface CheckoutLine {
  variantId: string
  productName: string
  productSlug: string
  colorName: string
  size: string
  sku: string
  unitPrice: number
  quantity: number
}

export interface NewOrder {
  userId: string
  email: string
  fullName: string
  phone: string
  addressLine1: string
  addressLine2?: string
  town: string
  county: string
  notes?: string
  deliveryOption: DeliveryOption
  paymentMethod: PaymentMethod
  subtotal: number
  deliveryFee: number
  total: number
  reservedUntil: Date
}

const ORDER_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

@injectable()
export class CheckoutRepository {
  constructor(@inject(TOKENS.Prisma) private readonly prisma: PrismaClient) {}

  async reserveAndCreate(order: NewOrder, lines: CheckoutLine[]) {
    return this.prisma.$transaction(async (tx) => {
      for (const line of lines) {
        const taken = await tx.productVariant.updateMany({
          where: { id: line.variantId, stock: { gte: line.quantity }, product: { isActive: true } },
          data: { stock: { decrement: line.quantity } },
        })
        if (taken.count === 0) {
          throw AppError.conflict(
            'INSUFFICIENT_STOCK',
            `${line.productName} (${line.colorName}, ${line.size}) no longer has ${line.quantity} in stock. Update your bag and try again.`,
          )
        }
      }

      const number = CheckoutRepository.orderNumber()
      return tx.order.create({
        data: {
          ...order,
          number,
          paymentReference: `studio-${number}-${randomBytes(4).toString('hex')}`,
          items: {
            create: lines.map((line) => ({ ...line, lineTotal: line.unitPrice * line.quantity })),
          },
        },
        include: orderInclude,
      })
    })
  }

  private static orderNumber() {
    const bytes = randomBytes(8)
    let code = ''
    for (const byte of bytes) code += ORDER_ALPHABET[byte % ORDER_ALPHABET.length]
    return `ST-${code}`
  }
}
