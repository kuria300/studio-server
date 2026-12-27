import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import { AppError } from '../../utilities/app-error.js'
import type { ProductListItem, ProductPresenter } from '../catalog/product.presenter.js'
import type { WishlistRepository } from './wishlist.repository.js'

@injectable()
export class WishlistService {
  constructor(
    @inject(TOKENS.WishlistRepository) private readonly wishlist: WishlistRepository,
    @inject(TOKENS.ProductPresenter) private readonly presenter: ProductPresenter,
  ) {}

  async list(userId: string): Promise<ProductListItem[]> {
    const rows = await this.wishlist.findActiveProducts(userId)
    return rows.map((row) => this.presenter.toListItem(row.product))
  }

  async add(userId: string, productId: string) {
    const product = await this.wishlist.findActiveProduct(productId)
    if (!product) throw AppError.notFound('PRODUCT_NOT_FOUND', 'Product not found')
    const created = (await this.wishlist.add(userId, productId)) > 0
    return { created, product: this.presenter.toListItem(product) }
  }

  async remove(userId: string, productId: string) {
    await this.wishlist.remove(userId, productId)
  }
}
