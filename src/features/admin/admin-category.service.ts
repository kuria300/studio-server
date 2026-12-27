import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import { AppError } from '../../utilities/app-error.js'
import type { AdminCategoryRepository } from './admin-category.repository.js'
import type { CreateCategoryInput, UpdateCategoryInput } from './admin.schemas.js'

interface CategoryRecord {
  id: string
  slug: string
  name: string
  position: number
  _count: { products: number }
}

@injectable()
export class AdminCategoryService {
  constructor(@inject(TOKENS.AdminCategoryRepository) private readonly categories: AdminCategoryRepository) {}

  async list() {
    return (await this.categories.findAll()).map((category) => this.present(category))
  }

  async create(input: CreateCategoryInput) {
    return this.present(await this.categories.create(input))
  }

  async update(id: string, input: UpdateCategoryInput) {
    await this.requireCategory(id)
    return this.present(await this.categories.update(id, input))
  }

  async delete(id: string) {
    const category = await this.requireCategory(id)
    if (category._count.products > 0) {
      throw AppError.conflict(
        'CATEGORY_IN_USE',
        `This category still has ${category._count.products} product(s); move or delete them first`,
      )
    }
    await this.categories.delete(id)
  }

  private async requireCategory(id: string) {
    const category = await this.categories.findById(id)
    if (!category) throw AppError.notFound('CATEGORY_NOT_FOUND', 'Category not found')
    return category
  }

  private present(category: CategoryRecord) {
    return {
      id: category.id,
      slug: category.slug,
      name: category.name,
      position: category.position,
      productCount: category._count.products,
    }
  }
}
