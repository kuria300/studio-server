import type { Request, Response } from 'express'
import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import { Validate } from '../../middleware/validate.js'
import type { AdminCategoryService } from './admin-category.service.js'
import { createCategorySchema, idParamsSchema, updateCategorySchema } from './admin.schemas.js'

@injectable()
export class AdminCategoryController {
  constructor(@inject(TOKENS.AdminCategoryService) private readonly categories: AdminCategoryService) {}

  list = async (_req: Request, res: Response) => {
    res.json(await this.categories.list())
  }

  create = async (req: Request, res: Response) => {
    res.status(201).json(await this.categories.create(Validate.body(req, createCategorySchema)))
  }

  update = async (req: Request, res: Response) => {
    const { id } = Validate.params(req, idParamsSchema)
    res.json(await this.categories.update(id, Validate.body(req, updateCategorySchema)))
  }

  delete = async (req: Request, res: Response) => {
    const { id } = Validate.params(req, idParamsSchema)
    await this.categories.delete(id)
    res.status(204).end()
  }
}
