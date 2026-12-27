import { inject, injectable } from 'tsyringe'
import type { PrismaClient } from '#prisma'
import { TOKENS } from '../../container.js'

export const publicUserSelect = {
  id: true,
  email: true,
  fullName: true,
  role: true,
} as const

@injectable()
export class UserRepository {
  constructor(@inject(TOKENS.Prisma) private readonly prisma: PrismaClient) {}

  findByEmailWithPassword(email: string) {
    return this.prisma.user.findUnique({
      where: { email },
      select: { ...publicUserSelect, passwordHash: true },
    })
  }

  findPublicById(id: string) {
    return this.prisma.user.findUnique({ where: { id }, select: publicUserSelect })
  }

  existsByEmail(email: string) {
    return this.prisma.user.count({ where: { email } }).then((count) => count > 0)
  }

  create(data: { email: string; fullName: string; passwordHash: string }) {
    return this.prisma.user.create({ data, select: publicUserSelect })
  }
}
