import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import { AppError } from '../../utilities/app-error.js'
import type { ProductPresenter } from '../catalog/product.presenter.js'
import type { CartRecord, CartRepository, LineChange } from './cart.repository.js'
import type { AddCartItemInput, MergeCartInput } from './cart.schemas.js'

@injectable()
export class CartService {
  constructor(
    @inject(TOKENS.CartRepository) private readonly carts: CartRepository,
    @inject(TOKENS.ProductPresenter) private readonly presenter: ProductPresenter,
  ) {}

  async getCart(userId: string) {
    return this.present(await this.carts.getOrCreateWithItems(userId))
  }

  async addItem(userId: string, input: AddCartItemInput) {
    const cartId = await this.carts.getOrCreateId(userId)
    const [variant] = await this.carts.findPurchasableVariants([input.variantId])
    if (!variant) throw AppError.notFound('VARIANT_NOT_FOUND', 'This item is no longer available')

    const [existing] = await this.carts.findLines(cartId, [input.variantId])
    const quantity = (existing?.quantity ?? 0) + input.quantity
    this.assertInStock(quantity, variant.stock)

    await this.carts.setLineQuantities(cartId, [{ variantId: input.variantId, quantity }])
    return this.getCart(userId)
  }

  async updateItem(userId: string, itemId: string, quantity: number) {
    const item = await this.carts.findOwnedItem(itemId, userId)
    if (!item) throw AppError.notFound('CART_ITEM_NOT_FOUND', 'Cart item not found')
    this.assertInStock(quantity, item.variant.stock)

    await this.carts.updateQuantity(item.id, quantity)
    return this.getCart(userId)
  }

  async removeItem(userId: string, itemId: string) {
    const deleted = await this.carts.deleteOwnedItem(itemId, userId)
    if (deleted === 0) throw AppError.notFound('CART_ITEM_NOT_FOUND', 'Cart item not found')
  }

  // Merges a guest cart: quantities add up, each line is capped at stock, unavailable variants are skipped.
  async merge(userId: string, input: MergeCartInput) {
    const incoming = new Map<string, number>()
    for (const item of input.items) {
      incoming.set(item.variantId, (incoming.get(item.variantId) ?? 0) + item.quantity)
    }
    const variantIds = [...incoming.keys()]
    if (variantIds.length === 0) return this.getCart(userId)

    const cartId = await this.carts.getOrCreateId(userId)
    const [variants, existingLines] = await Promise.all([
      this.carts.findPurchasableVariants(variantIds),
      this.carts.findLines(cartId, variantIds),
    ])
    const existing = new Map(existingLines.map((line) => [line.variantId, line.quantity]))

    const changes: LineChange[] = []
    for (const variant of variants) {
      const wanted = (existing.get(variant.id) ?? 0) + (incoming.get(variant.id) ?? 0)
      const quantity = Math.min(wanted, variant.stock)
      if (quantity > 0) changes.push({ variantId: variant.id, quantity })
    }
    if (changes.length > 0) await this.carts.setLineQuantities(cartId, changes)
    return this.getCart(userId)
  }

  private assertInStock(quantity: number, stock: number) {
    if (quantity > stock) {
      throw AppError.conflict(
        'INSUFFICIENT_STOCK',
        stock === 0 ? 'This item is out of stock' : `Only ${stock} left in stock`,
      )
    }
  }

  private present(cart: CartRecord) {
    const items = cart.items.map((item) => {
      const { color, product, ...variant } = item.variant
      return {
        id: item.id,
        quantity: item.quantity,
        variant,
        color,
        product: this.presenter.toListItem(product),
        lineTotal: product.price * item.quantity,
      }
    })
    return {
      items,
      count: items.reduce((sum, item) => sum + item.quantity, 0),
      subtotal: items.reduce((sum, item) => sum + item.lineTotal, 0),
    }
  }
}
