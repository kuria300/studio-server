import { randomUUID } from 'node:crypto'
import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import { AppError } from '../../utilities/app-error.js'
import type { Page } from '../../utilities/query-schemas.js'
import type { ProductListItem, ProductPresenter } from '../catalog/product.presenter.js'
import type { ImageInspector } from '../storage/image-inspector.js'
import type { ObjectStorage } from '../storage/object-storage.js'
import type { AdminProductRepository } from './admin-product.repository.js'
import type {
  AdminProductListQuery,
  CreateColorInput,
  CreateImageInput,
  CreateProductInput,
  CreateVariantInput,
  StockUpdateInput,
  UpdateColorInput,
  UpdateImageInput,
  UpdateProductInput,
  UpdateVariantInput,
  UploadImageQuery,
} from './admin.schemas.js'

export interface AdminProductListItem extends ProductListItem {
  isActive: boolean
  totalStock: number
}

@injectable()
export class AdminProductService {
  constructor(
    @inject(TOKENS.AdminProductRepository) private readonly products: AdminProductRepository,
    @inject(TOKENS.ProductPresenter) private readonly presenter: ProductPresenter,
    @inject(TOKENS.ObjectStorage) private readonly storage: ObjectStorage,
    @inject(TOKENS.ImageInspector) private readonly inspector: ImageInspector,
  ) {}

  // ─── Products ─────────────────────────────────────────────────────────

  async list(query: AdminProductListQuery): Promise<Page<AdminProductListItem>> {
    const { items, total } = await this.products.findProducts(query)
    return {
      items: items.map((product) => ({
        ...this.presenter.toListItem(product),
        isActive: product.isActive,
        totalStock: product.variants.reduce((sum, variant) => sum + variant.stock, 0),
      })),
      page: query.page,
      limit: query.limit,
      total,
    }
  }

  async get(id: string) {
    const product = await this.products.findProductDetail(id)
    if (!product) throw AppError.notFound('PRODUCT_NOT_FOUND', 'Product not found')
    return {
      ...this.presenter.toDetail(product),
      isActive: product.isActive,
      totalStock: product.variants.reduce((sum, variant) => sum + variant.stock, 0),
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
    }
  }

  async create(input: CreateProductInput) {
    await this.assertCategoryExists(input.categoryId)
    const { id } = await this.products.createProduct(input)
    return this.get(id)
  }

  async update(id: string, input: UpdateProductInput) {
    const current = await this.requireProduct(id)
    if (input.categoryId && input.categoryId !== current.categoryId) {
      await this.assertCategoryExists(input.categoryId)
    }
    // Validate the price pair against the values the row will have after the update.
    const price = input.price ?? current.price
    const compareAtPrice = input.compareAtPrice === undefined ? current.compareAtPrice : input.compareAtPrice
    if (compareAtPrice !== null && compareAtPrice <= price) {
      throw AppError.unprocessable('INVALID_PRICE', 'compareAtPrice must be greater than price')
    }
    await this.products.updateProduct(id, input)
    return this.get(id)
  }

  async delete(id: string) {
    await this.requireProduct(id)
    const urls = await this.products.imageUrlsOf(id)
    await this.products.deleteProduct(id)
    for (const url of urls) await this.removeUploadedFile(id, url)
  }

  // ─── Colours ──────────────────────────────────────────────────────────

  async addColor(productId: string, input: CreateColorInput) {
    await this.requireProduct(productId)
    return this.products.createColor(productId, input)
  }

  async updateColor(colorId: string, input: UpdateColorInput) {
    await this.requireColor(colorId)
    return this.products.updateColor(colorId, input)
  }

  async deleteColor(colorId: string) {
    await this.requireColor(colorId)
    await this.products.deleteColor(colorId)
  }

  // ─── Variants ─────────────────────────────────────────────────────────

  async addVariant(productId: string, input: CreateVariantInput) {
    await this.requireProduct(productId)
    await this.assertColorBelongsTo(input.colorId, productId)
    return this.products.createVariant(productId, input)
  }

  async updateVariant(variantId: string, input: UpdateVariantInput) {
    const variant = await this.requireVariant(variantId)
    if (input.colorId && input.colorId !== variant.colorId) {
      await this.assertColorBelongsTo(input.colorId, variant.productId)
    }
    return this.products.updateVariant(variantId, input)
  }

  async deleteVariant(variantId: string) {
    await this.requireVariant(variantId)
    await this.products.deleteVariant(variantId)
  }

  async updateStock(variantId: string, input: StockUpdateInput) {
    await this.requireVariant(variantId)
    if ('stock' in input) return this.products.setStock(variantId, input.stock)

    const applied = await this.products.applyStockDelta(variantId, input.delta)
    if (!applied) {
      throw AppError.conflict('INSUFFICIENT_STOCK', 'Stock cannot go below 0')
    }
    return this.requireVariant(variantId)
  }

  // ─── Images ───────────────────────────────────────────────────────────

  async addImage(productId: string, input: CreateImageInput) {
    await this.requireProduct(productId)
    if (input.colorId) await this.assertColorBelongsTo(input.colorId, productId)
    return this.products.createImage(productId, input)
  }

  /** Stores an uploaded photo in the bucket and adds it to the product. */
  async uploadImage(productId: string, file: unknown, query: UploadImageQuery) {
    const product = await this.requireProduct(productId)
    if (query.colorId) await this.assertColorBelongsTo(query.colorId, productId)
    const { key, url } = await this.store(productId, file)
    try {
      return await this.products.createImage(productId, { url, alt: query.alt ?? product.name, colorId: query.colorId })
    } catch (error) {
      await this.discard(key)
      throw error
    }
  }

  /** Swaps a photo's file and keeps its alt text, colour and position. */
  async replaceImageFile(imageId: string, file: unknown) {
    const image = await this.requireImage(imageId)
    const { key, url } = await this.store(image.productId, file)
    let updated
    try {
      updated = await this.products.updateImage(imageId, { url })
    } catch (error) {
      await this.discard(key)
      throw error
    }
    await this.removeUploadedFile(image.productId, image.url)
    return updated
  }

  async updateImage(imageId: string, input: UpdateImageInput) {
    const image = await this.requireImage(imageId)
    if (input.colorId) await this.assertColorBelongsTo(input.colorId, image.productId)
    return this.products.updateImage(imageId, input)
  }

  async deleteImage(imageId: string) {
    const image = await this.requireImage(imageId)
    const deleted = await this.products.deleteImage(imageId)
    if (deleted === 0) throw AppError.notFound('IMAGE_NOT_FOUND', 'Image not found')
    await this.removeUploadedFile(image.productId, image.url)
  }

  private async store(productId: string, file: unknown) {
    if (!this.storage.configured) {
      throw new AppError(503, 'STORAGE_NOT_CONFIGURED', 'Photo uploads are not set up yet')
    }
    const { contentType, extension } = this.inspector.inspect(file)
    const key = `products/${productId}/${randomUUID()}.${extension}`
    const url = await this.storage.put(key, file as Buffer, contentType)
    return { key, url }
  }

  /**
   * Deletes a file this shop uploaded for the product (products/<productId>/…) once no image uses it.
   * Seed photos, pasted URLs and other hosts are never touched. A failed delete only leaves an
   * orphan file behind, so it is logged instead of failing the request.
   */
  private async removeUploadedFile(productId: string, url: string) {
    const key = this.storage.keyFromUrl(url)
    if (!key || !key.startsWith(`products/${productId}/`)) return
    if ((await this.products.countImagesWithUrl(url)) > 0) return
    await this.discard(key)
  }

  private async discard(key: string) {
    try {
      await this.storage.delete(key)
    } catch (error) {
      console.error(`[storage] could not delete ${key}; it is now an orphan file`, error)
    }
  }

  // ─── Guards ───────────────────────────────────────────────────────────

  private async requireProduct(id: string) {
    const product = await this.products.findProduct(id)
    if (!product) throw AppError.notFound('PRODUCT_NOT_FOUND', 'Product not found')
    return product
  }

  private async requireColor(id: string) {
    const color = await this.products.findColor(id)
    if (!color) throw AppError.notFound('COLOR_NOT_FOUND', 'Colour not found')
    return color
  }

  private async requireImage(id: string) {
    const image = await this.products.findImage(id)
    if (!image) throw AppError.notFound('IMAGE_NOT_FOUND', 'Image not found')
    return image
  }

  private async requireVariant(id: string) {
    const variant = await this.products.findVariant(id)
    if (!variant) throw AppError.notFound('VARIANT_NOT_FOUND', 'Variant not found')
    return variant
  }

  private async assertCategoryExists(categoryId: string) {
    if (!(await this.products.categoryExists(categoryId))) {
      throw AppError.unprocessable('INVALID_CATEGORY', 'Category does not exist')
    }
  }

  private async assertColorBelongsTo(colorId: string, productId: string) {
    const color = await this.products.findColor(colorId)
    if (!color || color.productId !== productId) {
      throw AppError.unprocessable('COLOR_PRODUCT_MISMATCH', 'This colour does not belong to the product')
    }
  }
}
