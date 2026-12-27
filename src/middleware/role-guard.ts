import type { NextFunction, Request, RequestHandler, Response } from 'express'
import type { Role } from '#prisma'
import { AppError } from '../utilities/app-error.js'

export class RoleGuard {
  constructor(private readonly role: Role) {}

  readonly handle: RequestHandler = (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      throw AppError.unauthorized('UNAUTHENTICATED', 'You need to sign in')
    }
    if (req.user.role !== this.role) {
      throw AppError.forbidden()
    }
    next()
  }
}
