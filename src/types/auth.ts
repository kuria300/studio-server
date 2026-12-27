import type { Role } from '#prisma'

export interface AuthUser {
  id: string
  role: Role
}

export interface PublicUser {
  id: string
  email: string
  fullName: string
  role: Role
}

export interface ValidatedInput {
  body?: unknown
  query?: unknown
  params?: unknown
}
