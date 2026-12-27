import type { Request } from 'express'
import type { AuthUser } from '../types/auth.js'
import { AppError } from './app-error.js'

export class CurrentUser {
  static of(req: Request): AuthUser {
    if (!req.user) throw AppError.unauthorized('UNAUTHENTICATED', 'You need to sign in')
    return req.user
  }
}
