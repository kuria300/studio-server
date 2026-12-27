import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import { AppError } from '../../utilities/app-error.js'
import type { Page } from '../../utilities/query-schemas.js'
import type { CatalogRepository } from './catalog.repository.js'
import type { ProductListQuery } from './catalog.schemas.js'
import type { ProductListItem, ProductPresenter } from './product.presenter.js'

const RELATED_LIMIT = 6

@injectable()
export class CatalogService {
  constructor(
    @inject(TOKENS.CatalogRepository) private readonly catalog: CatalogRepository,
    @inject(TOKENS.ProductPresenter) private readonly presenter: ProductPresenter,
  ) {}

  async listCategories() {
    const categories = await this.catalog.findCategoriesWithActiveCount()
    return categories.map((category) => ({
      id: category.id,
      slug: category.slug,
      name: category.name,
      position: category.position,
      productCount: category._count.products,
    }))
  }

  async listProducts(query: ProductListQuery): Promise<Page<ProductListItem>> {
    const { items, total } = await this.catalog.findActiveProducts(query)
    return {
      items: items.map((item) => this.presenter.toListItem(item)),
      page: query.page,
      limit: query.limit,
      total,
    }
  }

  async getProduct(slug: string) {
    const product = await this.catalog.findActiveBySlug(slug)
    if (!product) throw AppError.notFound('PRODUCT_NOT_FOUND', 'Product not found')

    const sameCategory = await this.catalog.findRelated(product.id, product.categoryId, RELATED_LIMIT)
    const others =
      sameCategory.length < RELATED_LIMIT
        ? await this.catalog.findOthers(product.id, product.categoryId, RELATED_LIMIT - sameCategory.length)
        : []

    const { sizeGuide, ...category } = product.category
    return {
      ...this.presenter.toDetail({ ...product, category }),
      sizeGuide: sizeGuide ? this.toSizeGuide(sizeGuide) : null,
      related: [...sameCategory, ...others].map((item) => this.presenter.toListItem(item)),
    }
  }

  async getSizeGuide(categorySlug: string) {
    const guide = await this.catalog.findSizeGuideByCategorySlug(categorySlug)
    if (!guide) throw AppError.notFound('SIZE_GUIDE_NOT_FOUND', 'No size guide for this category')
    return this.toSizeGuide(guide)
  }

  private toSizeGuide(guide: {
    unit: string
    rows: { size: string; chest: string; length: string; sleeve: string }[]
  }) {
    return {
      unit: guide.unit,
      rows: guide.rows.map(({ size, chest, length, sleeve }) => ({ size, chest, length, sleeve })),
    }
  }
}
