import { inject, injectable } from 'tsyringe'
import type { Prisma, PrismaClient } from '#prisma'
import { TOKENS } from '../../container.js'
import type { ProductListQuery } from './catalog.schemas.js'
import { productDetailInclude, productListInclude } from './product.presenter.js'

const SORTS: Record<ProductListQuery['sort'], Prisma.ProductOrderByWithRelationInput[]> = {
  latest: [{ createdAt: 'desc' }, { id: 'asc' }],
  price_asc: [{ price: 'asc' }, { id: 'asc' }],
  price_desc: [{ price: 'desc' }, { id: 'asc' }],
}

@injectable()
export class CatalogRepository {
  constructor(@inject(TOKENS.Prisma) private readonly prisma: PrismaClient) {}

  findCategoriesWithActiveCount() {
    return this.prisma.category.findMany({
      orderBy: [{ position: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { products: { where: { isActive: true } } } } },
    })
  }

  async findActiveProducts(query: ProductListQuery) {
    const where = this.buildWhere(query)
    const [items, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        include: productListInclude,
        orderBy: SORTS[query.sort],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.product.count({ where }),
    ])
    return { items, total }
  }

  findActiveBySlug(slug: string) {
    return this.prisma.product.findFirst({
      where: { slug, isActive: true },
      include: {
        ...productDetailInclude,
        category: {
          select: {
            id: true,
            slug: true,
            name: true,
            sizeGuide: { select: { unit: true, rows: { orderBy: { position: 'asc' } } } },
          },
        },
      },
    })
  }

  findRelated(productId: string, categoryId: string, take: number) {
    return this.prisma.product.findMany({
      where: { isActive: true, categoryId, id: { not: productId } },
      include: productListInclude,
      orderBy: SORTS.latest,
      take,
    })
  }

  findOthers(productId: string, categoryId: string, take: number) {
    return this.prisma.product.findMany({
      where: { isActive: true, categoryId: { not: categoryId }, id: { not: productId } },
      include: productListInclude,
      orderBy: SORTS.latest,
      take,
    })
  }

  findSizeGuideByCategorySlug(slug: string) {
    return this.prisma.sizeGuide.findFirst({
      where: { category: { slug } },
      select: { unit: true, rows: { orderBy: { position: 'asc' } } },
    })
  }

  private buildWhere(query: ProductListQuery): Prisma.ProductWhereInput {
    const where: Prisma.ProductWhereInput = { isActive: true }
    if (query.category) where.category = { slug: query.category }
    if (query.q) {
      where.OR = [
        { name: { contains: query.q, mode: 'insensitive' } },
        { description: { contains: query.q, mode: 'insensitive' } },
        { category: { name: { contains: query.q, mode: 'insensitive' } } },
      ]
    }
    // onSale=false means "no filter", so a UI toggle that sends false never hides sale items.
    if (query.onSale === true) where.compareAtPrice = { not: null }
    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      where.price = { gte: query.minPrice, lte: query.maxPrice }
    }
    // Colour + size together must match the same variant (e.g. "Black in M"), not one each.
    if (query.colour && query.size) {
      where.variants = {
        some: { size: query.size, color: { name: { equals: query.colour, mode: 'insensitive' } } },
      }
    } else if (query.colour) {
      where.colors = { some: { name: { equals: query.colour, mode: 'insensitive' } } }
    } else if (query.size) {
      where.variants = { some: { size: query.size } }
    }
    return where
  }
}
