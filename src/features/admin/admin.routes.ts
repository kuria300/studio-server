import express, { Router } from 'express'
import { container, TOKENS } from '../../container.js'
import type { AuthGuard } from '../../middleware/auth-guard.js'
import { RoleGuard } from '../../middleware/role-guard.js'
import { Validate } from '../../middleware/validate.js'
import type { AdminCategoryController } from './admin-category.controller.js'
import type { AdminOrderController } from './admin-order.controller.js'
import type { AdminProductController } from './admin-product.controller.js'
import { IMAGE_CONTENT_TYPES, MAX_IMAGE_BYTES } from '../storage/image-inspector.js'
import {
  adminOrderListQuerySchema,
  adminOrderStatusSchema,
  adminProductListQuerySchema,
  colorParamsSchema,
  createCategorySchema,
  createColorSchema,
  createImageSchema,
  createProductSchema,
  createVariantSchema,
  idParamsSchema,
  imageParamsSchema,
  stockUpdateSchema,
  updateCategorySchema,
  updateColorSchema,
  updateImageSchema,
  updateProductSchema,
  updateVariantSchema,
  uploadImageQuerySchema,
  variantParamsSchema,
} from './admin.schemas.js'

export class AdminRoutes {
  build() {
    const categories = container.resolve<AdminCategoryController>(TOKENS.AdminCategoryController)
    const products = container.resolve<AdminProductController>(TOKENS.AdminProductController)
    const orders = container.resolve<AdminOrderController>(TOKENS.AdminOrderController)
    const router = Router()

    router.use(container.resolve<AuthGuard>(TOKENS.AuthGuard).handle, new RoleGuard('ADMIN').handle)

    const byId = new Validate({ params: idParamsSchema }).handle
    const byColor = new Validate({ params: colorParamsSchema }).handle
    const byVariant = new Validate({ params: variantParamsSchema }).handle

    router.get('/categories', categories.list)
    router.post('/categories', new Validate({ body: createCategorySchema }).handle, categories.create)
    router.patch(
      '/categories/:id',
      new Validate({ params: idParamsSchema, body: updateCategorySchema }).handle,
      categories.update,
    )
    router.delete('/categories/:id', byId, categories.delete)

    router.get('/products', new Validate({ query: adminProductListQuerySchema }).handle, products.list)
    router.post('/products', new Validate({ body: createProductSchema }).handle, products.create)
    router.get('/products/:id', byId, products.get)
    router.patch(
      '/products/:id',
      new Validate({ params: idParamsSchema, body: updateProductSchema }).handle,
      products.update,
    )
    router.delete('/products/:id', byId, products.delete)

    router.post(
      '/products/:id/colors',
      new Validate({ params: idParamsSchema, body: createColorSchema }).handle,
      products.addColor,
    )
    router.patch(
      '/colors/:colorId',
      new Validate({ params: colorParamsSchema, body: updateColorSchema }).handle,
      products.updateColor,
    )
    router.delete('/colors/:colorId', byColor, products.deleteColor)

    router.post(
      '/products/:id/variants',
      new Validate({ params: idParamsSchema, body: createVariantSchema }).handle,
      products.addVariant,
    )
    router.patch(
      '/variants/:variantId/stock',
      new Validate({ params: variantParamsSchema, body: stockUpdateSchema }).handle,
      products.updateStock,
    )
    router.patch(
      '/variants/:variantId',
      new Validate({ params: variantParamsSchema, body: updateVariantSchema }).handle,
      products.updateVariant,
    )
    router.delete('/variants/:variantId', byVariant, products.deleteVariant)

    router.post(
      '/products/:id/images',
      new Validate({ params: idParamsSchema, body: createImageSchema }).handle,
      products.addImage,
    )
    // Photo files are sent as the raw request body (Content-Type image/jpeg|png|webp), so no
    // multipart parser is needed. The service checks the bytes, not this header.
    const imageFile = express.raw({ type: [...IMAGE_CONTENT_TYPES], limit: MAX_IMAGE_BYTES })
    router.post(
      '/products/:id/images/upload',
      new Validate({ params: idParamsSchema, query: uploadImageQuerySchema }).handle,
      imageFile,
      products.uploadImage,
    )
    router.put('/images/:imageId/file', new Validate({ params: imageParamsSchema }).handle, imageFile, products.replaceImageFile)
    router.patch(
      '/images/:imageId',
      new Validate({ params: imageParamsSchema, body: updateImageSchema }).handle,
      products.updateImage,
    )
    router.delete('/images/:imageId', new Validate({ params: imageParamsSchema }).handle, products.deleteImage)

    router.get('/orders', new Validate({ query: adminOrderListQuerySchema }).handle, orders.list)
    router.get('/orders/:id', byId, orders.get)
    router.patch(
      '/orders/:id/status',
      new Validate({ params: idParamsSchema, body: adminOrderStatusSchema }).handle,
      orders.updateStatus,
    )

    return router
  }
}
