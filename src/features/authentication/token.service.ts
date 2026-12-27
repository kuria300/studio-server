import { createHash, randomBytes } from 'node:crypto'
import jwt from 'jsonwebtoken'
import { inject, injectable } from 'tsyringe'
import { z } from 'zod'
import { Role } from '#prisma'
import { TOKENS } from '../../container.js'
import type { AuthUser } from '../../types/auth.js'
import { AppError } from '../../utilities/app-error.js'
import type { AppConfig } from '../../utilities/config.js'

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000

const accessPayloadSchema = z.object({
  sub: z.string().min(1),
  role: z.enum(Role),
})

@injectable()
export class TokenService {
  constructor(@inject(TOKENS.Config) private readonly config: AppConfig) {}

  signAccessToken(user: AuthUser) {
    return jwt.sign({ sub: user.id, role: user.role }, this.config.jwtAccessSecret, {
      algorithm: 'HS256',
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    })
  }

  verifyAccessToken(token: string): AuthUser {
    let decoded: string | jwt.JwtPayload
    try {
      decoded = jwt.verify(token, this.config.jwtAccessSecret, { algorithms: ['HS256'] })
    } catch (error) {
      if (error instanceof jwt.TokenExpiredError) {
        throw AppError.unauthorized('TOKEN_EXPIRED', 'Your session has expired')
      }
      throw AppError.unauthorized('UNAUTHENTICATED', 'You need to sign in')
    }
    const payload = accessPayloadSchema.safeParse(decoded)
    if (!payload.success) {
      throw AppError.unauthorized('UNAUTHENTICATED', 'You need to sign in')
    }
    return { id: payload.data.sub, role: payload.data.role }
  }

  // Opaque refresh token: only its SHA-256 hash is stored, so a database leak cannot be replayed.
  createRefreshToken() {
    const raw = randomBytes(48).toString('base64url')
    return {
      raw,
      hash: this.hashRefreshToken(raw),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    }
  }

  hashRefreshToken(raw: string) {
    return createHash('sha256').update(raw).digest('hex')
  }
}
