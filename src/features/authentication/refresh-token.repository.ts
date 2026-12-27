import { inject, injectable } from 'tsyringe'
import type { PrismaClient } from '#prisma'
import { TOKENS } from '../../container.js'
import { publicUserSelect } from './user.repository.js'

interface NewRefreshToken {
  userId: string
  hash: string
  expiresAt: Date
}

@injectable()
export class RefreshTokenRepository {
  constructor(@inject(TOKENS.Prisma) private readonly prisma: PrismaClient) {}

  create(token: NewRefreshToken) {
    return this.prisma.refreshToken.create({
      data: { userId: token.userId, tokenHash: token.hash, expiresAt: token.expiresAt },
    })
  }

  findByHash(tokenHash: string) {
    return this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: { select: publicUserSelect } },
    })
  }

  rotate(oldId: string, replacement: NewRefreshToken) {
    return this.prisma.$transaction(async (tx) => {
      const revoked = await tx.refreshToken.updateMany({
        where: { id: oldId, revokedAt: null },
        data: { revokedAt: new Date() },
      })
      if (revoked.count === 0) return null

      const created = await tx.refreshToken.create({
        data: { userId: replacement.userId, tokenHash: replacement.hash, expiresAt: replacement.expiresAt },
      })
      await tx.refreshToken.update({ where: { id: oldId }, data: { replacedById: created.id } })
      return created
    })
  }

  revokeByHash(tokenHash: string) {
    return this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    })
  }

  revokeAllForUser(userId: string) {
    return this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    })
  }
}
