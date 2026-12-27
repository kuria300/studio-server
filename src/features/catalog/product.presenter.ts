import { injectable } from 'tsyringe'
import type { Prisma } from '#prisma'
import { SizeOrder } from '../../utilities/size-order.js'

export const productListInclude = {
  category: { select: { slug: true, name: true } },
  colors: { select: { id: true, name: true, hex: true }, orderBy: { position: 'asc' } },
  images: { select: { url: true, alt: true }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], take: 1 },
} satisfies Prisma.ProductInclude

export const productDetailInclude = {
  category: { select: { id: true, slug: true, name: true } },
  colors: { select: { id: true, name: true, hex: true, position: true }, orderBy: { position: 'asc' } },
  images: {
    select: { id: true, url: true, alt: true, colorId: true, position: true },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
  },
  variants: {
    select: { id: true, colorId: true, size: true, sku: true, stock: true, color: { select: { position: true } } },
  },
} satisfies Prisma.ProductInclude

export type ProductListRecord = Prisma.ProductGetPayload<{ include: typeof productListInclude }>
export type ProductDetailRecord = Prisma.ProductGetPayload<{ include: typeof productDetailInclude }>

export interface ProductListItem {
  id: string
  slug: string
  name: string
  description: string
  price: number
  compareAtPrice: number | null
  badge: string | null
  badgeDark: boolean
  silhouette: string
  category: { slug: string; name: string }
  colors: { id: string; name: string; hex: string }[]
  image: { url: string; alt: string } | null
}

// One place that turns Prisma rows into the API's product shapes (shared by catalog, cart, wishlist, admin).
@injectable()
export class ProductPresenter {
  toListItem(product: ProductListRecord): ProductListItem {
    return {
      id: product.id,
      slug: product.slug,
      name: product.name,
      description: product.description,
      price: product.price,
      compareAtPrice: product.compareAtPrice,
      badge: product.badge,
      badgeDark: product.badgeDark,
      silhouette: product.silhouette,
      category: product.category,
      colors: product.colors,
      image: product.images[0] ?? null,
    }
  }

  toDetail(product: ProductDetailRecord) {
    const variants = [...product.variants]
      .sort((a, b) => a.color.position - b.color.position || SizeOrder.compare(a.size, b.size))
      .map(({ color: _color, ...variant }) => variant)

    return {
      id: product.id,
      slug: product.slug,
      name: product.name,
      description: product.description,
      price: product.price,
      compareAtPrice: product.compareAtPrice,
      badge: product.badge,
      badgeDark: product.badgeDark,
      silhouette: product.silhouette,
      details: product.details,
      category: product.category,
      colors: product.colors.map(({ position: _position, ...color }) => color),
      images: product.images,
      variants,
      sizes: SizeOrder.distinctSorted(variants.map((variant) => variant.size)),
    }
  }
}
