import { inject, injectable } from 'tsyringe'
import type { PrismaClient } from '#prisma'
import { TOKENS } from '../../container.js'
import type { CreateCategoryInput, UpdateCategoryInput } from './admin.schemas.js'

const withProductCount = { _count: { select: { products: true } } } as const

@injectable()
export class AdminCategoryRepository {
  constructor(@inject(TOKENS.Prisma) private readonly prisma: PrismaClient) {}

  findAll() {
    return this.prisma.category.findMany({ orderBy: [{ position: 'asc' }, { name: 'asc' }], include: withProductCount })
  }

  findById(id: string) {
    return this.prisma.category.findUnique({ where: { id }, include: withProductCount })
  }

  create(data: CreateCategoryInput) {
    return this.prisma.category.create({ data, include: withProductCount })
  }

  update(id: string, data: UpdateCategoryInput) {
    return this.prisma.category.update({ where: { id }, data, include: withProductCount })
  }

  delete(id: string) {
    return this.prisma.category.delete({ where: { id } })
  }
}
