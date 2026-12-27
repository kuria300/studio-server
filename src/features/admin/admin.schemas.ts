import { z } from 'zod'
import { OrderStatus, Silhouette } from '#prisma'
import { idSchema, paginationShape, slugSchema } from '../../utilities/query-schemas.js'

const nonEmpty = <T extends Record<string, unknown>>(value: T) => Object.values(value).some((v) => v !== undefined)
const atLeastOneField = { message: 'Provide at least one field to update' }

// ─── Categories ─────────────────────────────────────────────────────────

const categoryFields = {
  slug: slugSchema,
  name: z.string().trim().min(1).max(80),
  position: z.number().int().min(0).max(10_000),
}

export const createCategorySchema = z.strictObject({ ...categoryFields, position: categoryFields.position.optional() })
export const updateCategorySchema = z
  .strictObject({
    slug: categoryFields.slug.optional(),
    name: categoryFields.name.optional(),
    position: categoryFields.position.optional(),
  })
  .refine(nonEmpty, atLeastOneField)

// ─── Products ───────────────────────────────────────────────────────────

export const productDetailsSchema = z
  .object({
    fabric: z.string().max(2000).optional(),
    specs: z.array(z.tuple([z.string().max(100), z.string().max(200)])).max(20).optional(),
    fit: z.string().max(2000).optional(),
    sustainability: z.string().max(2000).optional(),
    shipping: z.string().max(2000).optional(),
  })
  .strict()

const price = z.number().int().min(0).max(100_000_000)

const productFields = {
  slug: slugSchema,
  name: z.string().trim().min(1).max(150),
  description: z.string().trim().min(1).max(300),
  categoryId: idSchema,
  price,
  compareAtPrice: price.nullable(),
  badge: z.string().trim().min(1).max(60).nullable(),
  badgeDark: z.boolean(),
  silhouette: z.enum(Silhouette),
  details: productDetailsSchema.nullable(),
  isActive: z.boolean(),
}

export const createProductSchema = z
  .strictObject({
    ...productFields,
    compareAtPrice: productFields.compareAtPrice.optional(),
    badge: productFields.badge.optional(),
    badgeDark: productFields.badgeDark.optional(),
    details: productFields.details.optional(),
    isActive: productFields.isActive.optional(),
  })
  .refine((p) => p.compareAtPrice == null || p.compareAtPrice > p.price, {
    message: 'compareAtPrice must be greater than price',
    path: ['compareAtPrice'],
  })

export const updateProductSchema = z.strictObject(productFields).partial().refine(nonEmpty, atLeastOneField)

export const adminProductListQuerySchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  category: slugSchema.optional(),
  ...paginationShape,
})

// ─── Colours, variants, stock, images ───────────────────────────────────

const colorFields = {
  name: z.string().trim().min(1).max(50),
  hex: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a 6-digit hex colour such as #1d1d1f').toLowerCase(),
  position: z.number().int().min(0).max(1000),
}

export const createColorSchema = z.strictObject({ ...colorFields, position: colorFields.position.optional() })
export const updateColorSchema = z.strictObject(colorFields).partial().refine(nonEmpty, atLeastOneField)

const variantFields = {
  colorId: idSchema,
  size: z.string().trim().min(1).max(20),
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .min(1)
    .max(64)
    .regex(/^[A-Z0-9-]+$/, 'SKU may only contain letters, numbers and hyphens'),
  stock: z.number().int().min(0).max(1_000_000),
}

export const createVariantSchema = z.strictObject(variantFields)
export const updateVariantSchema = z.strictObject(variantFields).partial().refine(nonEmpty, atLeastOneField)

export const stockUpdateSchema = z.union([
  z.object({ stock: variantFields.stock }).strict(),
  z
    .object({ delta: z.number().int().min(-1_000_000).max(1_000_000).refine((d) => d !== 0, 'delta cannot be 0') })
    .strict(),
])

// Relative paths are served by the Next.js UI from public/; otherwise an absolute http(s) URL.
const imageUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => (value.startsWith('/') && !value.startsWith('//')) || /^https?:\/\//i.test(value), {
    message: 'Use a path starting with / or an http(s) URL',
  })

export const createImageSchema = z.strictObject({
  url: imageUrl,
  alt: z.string().trim().min(1).max(200),
  colorId: idSchema.optional(),
  position: z.number().int().min(0).max(1000).optional(),
})

// The file itself is the request body, so its details travel in the query string.
export const uploadImageQuerySchema = z.object({
  alt: z.string().trim().min(1).max(200).optional(),
  colorId: idSchema.optional(),
})

export const updateImageSchema = z
  .strictObject({
    alt: createImageSchema.shape.alt.optional(),
    // null shows the photo for every colour.
    colorId: idSchema.nullable().optional(),
    position: z.number().int().min(0).max(1000).optional(),
  })
  .refine(nonEmpty, atLeastOneField)

// ─── Params ─────────────────────────────────────────────────────────────

// ─── Orders ─────────────────────────────────────────────────────────────

export const adminOrderListQuerySchema = z.object({
  status: z.enum(OrderStatus).optional(),
  q: z.string().trim().min(1).max(100).optional(),
  ...paginationShape,
})

export const adminOrderStatusSchema = z.strictObject({
  status: z.enum([OrderStatus.SHIPPED, OrderStatus.DELIVERED]),
})

export const idParamsSchema = z.object({ id: idSchema })
export const colorParamsSchema = z.object({ colorId: idSchema })
export const variantParamsSchema = z.object({ variantId: idSchema })
export const imageParamsSchema = z.object({ imageId: idSchema })

export type CreateCategoryInput = z.output<typeof createCategorySchema>
export type UpdateCategoryInput = z.output<typeof updateCategorySchema>
export type ProductDetailsInput = z.output<typeof productDetailsSchema>
export type CreateProductInput = z.output<typeof createProductSchema>
export type UpdateProductInput = z.output<typeof updateProductSchema>
export type AdminProductListQuery = z.output<typeof adminProductListQuerySchema>
export type CreateColorInput = z.output<typeof createColorSchema>
export type UpdateColorInput = z.output<typeof updateColorSchema>
export type CreateVariantInput = z.output<typeof createVariantSchema>
export type UpdateVariantInput = z.output<typeof updateVariantSchema>
export type StockUpdateInput = z.output<typeof stockUpdateSchema>
export type CreateImageInput = z.output<typeof createImageSchema>
export type UploadImageQuery = z.output<typeof uploadImageQuerySchema>
export type UpdateImageInput = z.output<typeof updateImageSchema>
