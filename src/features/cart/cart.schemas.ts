import { z } from 'zod'
import { idSchema } from '../../utilities/query-schemas.js'

const quantity = z.number().int().min(1).max(20)

export const addCartItemSchema = z.strictObject({ variantId: idSchema, quantity })
export const updateCartItemSchema = z.strictObject({ quantity })
export const cartItemParamsSchema = z.object({ id: idSchema })
export const mergeCartSchema = z.strictObject({
  items: z.array(z.strictObject({ variantId: idSchema, quantity })).max(50),
})

export type AddCartItemInput = z.output<typeof addCartItemSchema>
export type MergeCartInput = z.output<typeof mergeCartSchema>
