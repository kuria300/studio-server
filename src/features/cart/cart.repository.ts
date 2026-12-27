import { inject, injectable } from 'tsyringe'
import { Prisma } from '#prisma'
import type { PrismaClient } from '#prisma'
import { TOKENS } from '../../container.js'
import { productListInclude } from '../catalog/product.presenter.js'

export const cartInclude = {
  items: {
    orderBy: { createdAt: 'asc' },
    include: {
      variant: {
        select: {
          id: true,
          size: true,
          sku: true,
          stock: true,
          color: { select: { name: true, hex: true } },
          product: { include: productListInclude },
        },
      },
    },
  },
} satisfies Prisma.CartInclude

export type CartRecord = Prisma.CartGetPayload<{ include: typeof cartInclude }>

export interface LineChange {
  variantId: string
  quantity: number
}

@injectable()
export class CartRepository {
  constructor(@inject(TOKENS.Prisma) private readonly prisma: PrismaClient) {}

  // Carts are created lazily, on the first read or write.
  getOrCreateWithItems(userId: string) {
    return this.retryOnUniqueRace(() =>
      this.prisma.cart.upsert({ where: { userId }, create: { userId }, update: {}, include: cartInclude }),
    )
  }

  async getOrCreateId(userId: string) {
    const cart = await this.retryOnUniqueRace(() =>
      this.prisma.cart.upsert({ where: { userId }, create: { userId }, update: {}, select: { id: true } }),
    )
    return cart.id
  }

  // Prisma runs this upsert as SELECT then INSERT, so two first requests for the same user can both
  // try to INSERT and one hits P2002 on carts_user_id_key. By then the row exists, so one retry
  // takes the update path.
  private async retryOnUniqueRace<T>(upsert: () => Promise<T>): Promise<T> {
    try {
      return await upsert()
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return upsert()
      }
      throw error
    }
  }

  findPurchasableVariants(variantIds: string[]) {
    return this.prisma.productVariant.findMany({
      where: { id: { in: variantIds }, product: { isActive: true } },
      select: { id: true, stock: true },
    })
  }

  findLines(cartId: string, variantIds: string[]) {
    return this.prisma.cartItem.findMany({
      where: { cartId, variantId: { in: variantIds } },
      select: { variantId: true, quantity: true },
    })
  }

  // Sets absolute quantities for several lines in one transaction.
  setLineQuantities(cartId: string, lines: LineChange[]) {
    return this.prisma.$transaction(
      lines.map((line) =>
        this.prisma.cartItem.upsert({
          where: { cartId_variantId: { cartId, variantId: line.variantId } },
          create: { cartId, variantId: line.variantId, quantity: line.quantity },
          update: { quantity: line.quantity },
        }),
      ),
    )
  }

  findOwnedItem(itemId: string, userId: string) {
    return this.prisma.cartItem.findFirst({
      where: { id: itemId, cart: { userId } },
      select: { id: true, variant: { select: { stock: true } } },
    })
  }

  updateQuantity(itemId: string, quantity: number) {
    return this.prisma.cartItem.update({ where: { id: itemId }, data: { quantity } })
  }

  deleteOwnedItem(itemId: string, userId: string) {
    return this.prisma.cartItem.deleteMany({ where: { id: itemId, cart: { userId } } }).then((result) => result.count)
  }
}
