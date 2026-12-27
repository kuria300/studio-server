import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import type { PublicUser } from '../../types/auth.js'
import { AppError } from '../../utilities/app-error.js'
import type { EmailNotifier } from '../email/email.notifier.js'
import type { LoginInput, RegisterInput } from './auth.schemas.js'
import type { PasswordHasher } from './password.hasher.js'
import type { RefreshTokenRepository } from './refresh-token.repository.js'
import type { TokenService } from './token.service.js'
import type { UserRepository } from './user.repository.js'

export interface AuthSession {
  user: PublicUser
  accessToken: string
  refreshToken: string
}

@injectable()
export class AuthService {
  constructor(
    @inject(TOKENS.UserRepository) private readonly users: UserRepository,
    @inject(TOKENS.RefreshTokenRepository) private readonly refreshTokens: RefreshTokenRepository,
    @inject(TOKENS.PasswordHasher) private readonly passwords: PasswordHasher,
    @inject(TOKENS.TokenService) private readonly tokens: TokenService,
    @inject(TOKENS.EmailNotifier) private readonly notifier: EmailNotifier,
  ) {}

  async register(input: RegisterInput): Promise<AuthSession> {
    if (await this.users.existsByEmail(input.email)) {
      throw AppError.conflict('EMAIL_TAKEN', 'An account with this email already exists')
    }
    const passwordHash = await this.passwords.hash(input.password)
    const user = await this.users.create({ email: input.email, fullName: input.fullName, passwordHash })
    // Not awaited: sign-up must not wait on (or fail because of) the email provider.
    // EmailNotifier never rejects, and the sweeper retries it if Resend was down.
    void this.notifier.welcome(user)
    return this.startSession(user)
  }

  async login(input: LoginInput): Promise<AuthSession> {
    const found = await this.users.findByEmailWithPassword(input.email)
    const passwordMatches = await this.passwords.verify(input.password, found?.passwordHash ?? null)
    if (!found || !passwordMatches) {
      throw AppError.unauthorized('INVALID_CREDENTIALS', 'Email or password is incorrect')
    }
    const { passwordHash: _omit, ...user } = found
    return this.startSession(user)
  }

  async refresh(rawToken: string | undefined): Promise<AuthSession> {
    if (!rawToken) {
      throw AppError.unauthorized('INVALID_REFRESH_TOKEN', 'Please sign in again')
    }
    const stored = await this.refreshTokens.findByHash(this.tokens.hashRefreshToken(rawToken))
    if (!stored) {
      throw AppError.unauthorized('INVALID_REFRESH_TOKEN', 'Please sign in again')
    }
    if (stored.revokedAt) {
      // A revoked token coming back means it was stolen or replayed: kill every session of this user.
      await this.refreshTokens.revokeAllForUser(stored.userId)
      throw AppError.unauthorized('REFRESH_TOKEN_REUSED', 'Please sign in again')
    }
    if (stored.expiresAt.getTime() <= Date.now()) {
      throw AppError.unauthorized('REFRESH_TOKEN_EXPIRED', 'Please sign in again')
    }

    const next = this.tokens.createRefreshToken()
    const rotated = await this.refreshTokens.rotate(stored.id, { userId: stored.userId, ...next })
    if (!rotated) {
      await this.refreshTokens.revokeAllForUser(stored.userId)
      throw AppError.unauthorized('REFRESH_TOKEN_REUSED', 'Please sign in again')
    }
    return {
      user: stored.user,
      accessToken: this.tokens.signAccessToken(stored.user),
      refreshToken: next.raw,
    }
  }

  async logout(rawToken: string | undefined) {
    if (rawToken) {
      await this.refreshTokens.revokeByHash(this.tokens.hashRefreshToken(rawToken))
    }
  }

  async me(userId: string): Promise<PublicUser> {
    const user = await this.users.findPublicById(userId)
    if (!user) {
      throw AppError.unauthorized('UNAUTHENTICATED', 'You need to sign in')
    }
    return user
  }

  private async startSession(user: PublicUser): Promise<AuthSession> {
    const refresh = this.tokens.createRefreshToken()
    await this.refreshTokens.create({ userId: user.id, ...refresh })
    return { user, accessToken: this.tokens.signAccessToken(user), refreshToken: refresh.raw }
  }
}
