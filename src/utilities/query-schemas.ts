import { z } from 'zod'

export const slugSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens')

export const idSchema = z.cuid('Invalid id')

export const booleanQuerySchema = z.enum(['true', 'false']).transform((value) => value === 'true')

export const paginationShape = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(60).default(24),
}

export interface Page<T> {
  items: T[]
  page: number
  limit: number
  total: number
}
