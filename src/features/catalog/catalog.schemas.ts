import { z } from 'zod'
import { booleanQuerySchema, paginationShape, slugSchema } from '../../utilities/query-schemas.js'

export const productListQuerySchema = z
  .object({
    category: slugSchema.optional(),
    q: z.string().trim().min(1).max(100).optional(),
    onSale: booleanQuerySchema.optional(),
    minPrice: z.coerce.number().int().min(0).optional(),
    maxPrice: z.coerce.number().int().min(0).optional(),
    colour: z.string().trim().min(1).max(50).optional(),
    size: z.string().trim().min(1).max(20).optional(),
    sort: z.enum(['latest', 'price_asc', 'price_desc']).default('latest'),
    ...paginationShape,
  })
  .refine((query) => query.minPrice === undefined || query.maxPrice === undefined || query.minPrice <= query.maxPrice, {
    message: 'minPrice must be less than or equal to maxPrice',
    path: ['minPrice'],
  })

export const productSlugParamsSchema = z.object({ slug: slugSchema })
export const categorySlugParamsSchema = z.object({ categorySlug: slugSchema })

export type ProductListQuery = z.output<typeof productListQuerySchema>
