import { Router } from 'express'
import { container, TOKENS } from '../../container.js'
import { Validate } from '../../middleware/validate.js'
import type { CatalogController } from './catalog.controller.js'
import { categorySlugParamsSchema, productListQuerySchema, productSlugParamsSchema } from './catalog.schemas.js'

export class CatalogRoutes {
  build() {
    const controller = container.resolve<CatalogController>(TOKENS.CatalogController)
    const router = Router()

    router.get('/categories', controller.listCategories)
    router.get('/products', new Validate({ query: productListQuerySchema }).handle, controller.listProducts)
    router.get('/products/:slug', new Validate({ params: productSlugParamsSchema }).handle, controller.getProduct)
    router.get(
      '/size-guides/:categorySlug',
      new Validate({ params: categorySlugParamsSchema }).handle,
      controller.getSizeGuide,
    )

    return router
  }
}
