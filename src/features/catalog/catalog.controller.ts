import type { Request, Response } from 'express'
import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import { Validate } from '../../middleware/validate.js'
import { categorySlugParamsSchema, productListQuerySchema, productSlugParamsSchema } from './catalog.schemas.js'
import type { CatalogService } from './catalog.service.js'

@injectable()
export class CatalogController {
  constructor(@inject(TOKENS.CatalogService) private readonly catalog: CatalogService) {}

  listCategories = async (_req: Request, res: Response) => {
    res.json(await this.catalog.listCategories())
  }

  listProducts = async (req: Request, res: Response) => {
    res.json(await this.catalog.listProducts(Validate.query(req, productListQuerySchema)))
  }

  getProduct = async (req: Request, res: Response) => {
    const { slug } = Validate.params(req, productSlugParamsSchema)
    res.json(await this.catalog.getProduct(slug))
  }

  getSizeGuide = async (req: Request, res: Response) => {
    const { categorySlug } = Validate.params(req, categorySlugParamsSchema)
    res.json(await this.catalog.getSizeGuide(categorySlug))
  }
}
