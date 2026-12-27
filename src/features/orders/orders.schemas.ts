import { z } from 'zod'
import { paginationShape } from '../../utilities/query-schemas.js'

export const orderListQuerySchema = z.object({
  page: paginationShape.page,
  limit: z.coerce.number().int().min(1).max(50).default(10),
})

export const orderNumberParamsSchema = z.object({
  number: z.string().trim().regex(/^ST-[0-9A-HJKMNP-TV-Z]{8}$/, 'Invalid order number'),
})
