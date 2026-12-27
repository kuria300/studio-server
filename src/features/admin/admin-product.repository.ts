import { inject, injectable } from 'tsyringe'
import { Prisma } from '#prisma'
import type { PrismaClient } from '#prisma'
import { TOKENS } from '../../container.js'
import { productDetailInclude, productListInclude } from '../catalog/product.presenter.js'
import type {
  AdminProductListQuery,
  CreateColorInput,
  CreateProductInput,
  CreateVariantInput,
  ProductDetailsInput,
  UpdateColorInput,
  UpdateProductInput,
  UpdateVariantInput,
} from './admin.schemas.js'

export const adminListInclude = {
  ...productListInclude,
  variants: { select: { stock: true } },
} satisfies Prisma.ProductInclude

const variantSelect = { id: true, productId: true, colorId: true, size: true, sku: true, stock: true } as const

@injectable()
export class AdminProductRepository {
  constructor(@inject(TOKENS.Prisma) private readonly prisma: PrismaClient) {}

  // ─── Products ─────────────────────────────────────────────────────────

  async findProducts(query: AdminProductListQuery) {
    const where: Prisma.ProductWhereInput = {}
    if (query.category) where.category = { slug: query.category }
    if (query.q) {
      where.OR = [
        { name: { contains: query.q, mode: 'insensitive' } },
        { slug: { contains: query.q, mode: 'insensitive' } },
        { description: { contains: query.q, mode: 'insensitive' } },
      ]
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        include: adminListInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.product.count({ where }),
    ])
    return { items, total }
  }

  findProductDetail(id: string) {
    return this.prisma.product.findUnique({ where: { id }, include: productDetailInclude })
  }

  findProduct(id: string) {
    return this.prisma.product.findUnique({
      where: { id },
      select: { id: true, name: true, price: true, compareAtPrice: true, categoryId: true },
    })
  }

  categoryExists(id: string) {
    return this.prisma.category.count({ where: { id } }).then((count) => count > 0)
  }

  createProduct(input: CreateProductInput) {
    const { details, ...data } = input
    return this.prisma.product.create({ data: { ...data, details: this.toJson(details) }, select: { id: true } })
  }

  updateProduct(id: string, input: UpdateProductInput) {
    const { details, ...data } = input
    return this.prisma.product.update({ where: { id }, data: { ...data, details: this.toJson(details) } })
  }

  deleteProduct(id: string) {
    return this.prisma.product.delete({ where: { id } })
  }

  // ─── Colours ──────────────────────────────────────────────────────────

  findColor(id: string) {
    return this.prisma.productColor.findUnique({ where: { id } })
  }

  async createColor(productId: string, input: CreateColorInput) {
    const position = input.position ?? (await this.prisma.productColor.count({ where: { productId } }))
    return this.prisma.productColor.create({ data: { ...input, productId, position } })
  }

  updateColor(id: string, input: UpdateColorInput) {
    return this.prisma.productColor.update({ where: { id }, data: input })
  }

  deleteColor(id: string) {
    return this.prisma.productColor.delete({ where: { id } })
  }

  // ─── Variants ─────────────────────────────────────────────────────────

  findVariant(id: string) {
    return this.prisma.productVariant.findUnique({ where: { id }, select: variantSelect })
  }

  createVariant(productId: string, input: CreateVariantInput) {
    return this.prisma.productVariant.create({ data: { ...input, productId }, select: variantSelect })
  }

  updateVariant(id: string, input: UpdateVariantInput) {
    return this.prisma.productVariant.update({ where: { id }, data: input, select: variantSelect })
  }

  deleteVariant(id: string) {
    return this.prisma.productVariant.delete({ where: { id } })
  }

  setStock(id: string, stock: number) {
    return this.prisma.productVariant.update({ where: { id }, data: { stock }, select: variantSelect })
  }

  /** Atomic relative change; returns false when it would take stock below 0. */
  async applyStockDelta(id: string, delta: number) {
    const result = await this.prisma.productVariant.updateMany({
      where: { id, stock: { gte: -delta } },
      data: { stock: { increment: delta } },
    })
    return result.count > 0
  }

  // ─── Images ───────────────────────────────────────────────────────────

  async createImage(productId: string, input: { url: string; alt: string; colorId?: string; position?: number }) {
    const position = input.position ?? (await this.prisma.productImage.count({ where: { productId } }))
    return this.prisma.productImage.create({
      data: { productId, url: input.url, alt: input.alt, colorId: input.colorId, position },
      select: { id: true, url: true, alt: true, colorId: true, position: true },
    })
  }

  findImage(id: string) {
    return this.prisma.productImage.findUnique({
      where: { id },
      select: { id: true, productId: true, url: true, alt: true, colorId: true, position: true },
    })
  }

  updateImage(id: string, data: { url?: string; alt?: string; colorId?: string | null; position?: number }) {
    return this.prisma.productImage.update({
      where: { id },
      data,
      select: { id: true, url: true, alt: true, colorId: true, position: true },
    })
  }

  deleteImage(id: string) {
    return this.prisma.productImage.deleteMany({ where: { id } }).then((result) => result.count)
  }

  countImagesWithUrl(url: string) {
    return this.prisma.productImage.count({ where: { url } })
  }

  async imageUrlsOf(productId: string) {
    const images = await this.prisma.productImage.findMany({ where: { productId }, select: { url: true } })
    return images.map((image) => image.url)
  }

  // undefined = leave unchanged, null = clear the column.
  private toJson(details: ProductDetailsInput | null | undefined) {
    if (details === undefined) return undefined
    if (details === null) return Prisma.DbNull
    return details
  }
}
