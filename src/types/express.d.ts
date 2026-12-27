import type { AuthUser, ValidatedInput } from './auth.js'

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser
      validated?: ValidatedInput
    }
  }
}

export {}
