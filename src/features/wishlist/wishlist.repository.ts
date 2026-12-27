import { inject, injectable } from 'tsyringe'
import type { PrismaClient } from '#prisma'
import { TOKENS } from '../../container.js'
import { productListInclude } from '../catalog/product.presenter.js'

@injectable()
export class WishlistRepository {
  constructor(@inject(TOKENS.Prisma) private readonly prisma: PrismaClient) {}

  findActiveProducts(userId: string) {
    return this.prisma.wishlistItem.findMany({
      where: { userId, product: { isActive: true } },
      orderBy: { createdAt: 'desc' },
      select: { product: { include: productListInclude } },
    })
  }

  findActiveProduct(productId: string) {
    return this.prisma.product.findFirst({ where: { id: productId, isActive: true }, include: productListInclude })
  }

  // ON CONFLICT DO NOTHING: returns 1 when newly added, 0 when it was already there.
  add(userId: string, productId: string) {
    return this.prisma.wishlistItem
      .createMany({ data: [{ userId, productId }], skipDuplicates: true })
      .then((result) => result.count)
  }

  remove(userId: string, productId: string) {
    return this.prisma.wishlistItem.deleteMany({ where: { userId, productId } })
  }
}
