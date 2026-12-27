import type { Request, Response } from 'express'
import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import { Validate } from '../../middleware/validate.js'
import type { AdminProductService } from './admin-product.service.js'
import {
  adminProductListQuerySchema,
  colorParamsSchema,
  createColorSchema,
  createImageSchema,
  createProductSchema,
  createVariantSchema,
  idParamsSchema,
  imageParamsSchema,
  stockUpdateSchema,
  updateColorSchema,
  updateImageSchema,
  updateProductSchema,
  updateVariantSchema,
  uploadImageQuerySchema,
  variantParamsSchema,
} from './admin.schemas.js'

@injectable()
export class AdminProductController {
  constructor(@inject(TOKENS.AdminProductService) private readonly products: AdminProductService) {}

  list = async (req: Request, res: Response) => {
    res.json(await this.products.list(Validate.query(req, adminProductListQuerySchema)))
  }

  get = async (req: Request, res: Response) => {
    res.json(await this.products.get(Validate.params(req, idParamsSchema).id))
  }

  create = async (req: Request, res: Response) => {
    res.status(201).json(await this.products.create(Validate.body(req, createProductSchema)))
  }

  update = async (req: Request, res: Response) => {
    const { id } = Validate.params(req, idParamsSchema)
    res.json(await this.products.update(id, Validate.body(req, updateProductSchema)))
  }

  delete = async (req: Request, res: Response) => {
    await this.products.delete(Validate.params(req, idParamsSchema).id)
    res.status(204).end()
  }

  addColor = async (req: Request, res: Response) => {
    const { id } = Validate.params(req, idParamsSchema)
    res.status(201).json(await this.products.addColor(id, Validate.body(req, createColorSchema)))
  }

  updateColor = async (req: Request, res: Response) => {
    const { colorId } = Validate.params(req, colorParamsSchema)
    res.json(await this.products.updateColor(colorId, Validate.body(req, updateColorSchema)))
  }

  deleteColor = async (req: Request, res: Response) => {
    await this.products.deleteColor(Validate.params(req, colorParamsSchema).colorId)
    res.status(204).end()
  }

  addVariant = async (req: Request, res: Response) => {
    const { id } = Validate.params(req, idParamsSchema)
    res.status(201).json(await this.products.addVariant(id, Validate.body(req, createVariantSchema)))
  }

  updateVariant = async (req: Request, res: Response) => {
    const { variantId } = Validate.params(req, variantParamsSchema)
    res.json(await this.products.updateVariant(variantId, Validate.body(req, updateVariantSchema)))
  }

  deleteVariant = async (req: Request, res: Response) => {
    await this.products.deleteVariant(Validate.params(req, variantParamsSchema).variantId)
    res.status(204).end()
  }

  updateStock = async (req: Request, res: Response) => {
    const { variantId } = Validate.params(req, variantParamsSchema)
    res.json(await this.products.updateStock(variantId, Validate.body(req, stockUpdateSchema)))
  }

  addImage = async (req: Request, res: Response) => {
    const { id } = Validate.params(req, idParamsSchema)
    res.status(201).json(await this.products.addImage(id, Validate.body(req, createImageSchema)))
  }

  uploadImage = async (req: Request, res: Response) => {
    const { id } = Validate.params(req, idParamsSchema)
    const query = Validate.query(req, uploadImageQuerySchema)
    res.status(201).json(await this.products.uploadImage(id, req.body, query))
  }

  replaceImageFile = async (req: Request, res: Response) => {
    const { imageId } = Validate.params(req, imageParamsSchema)
    res.json(await this.products.replaceImageFile(imageId, req.body))
  }

  updateImage = async (req: Request, res: Response) => {
    const { imageId } = Validate.params(req, imageParamsSchema)
    res.json(await this.products.updateImage(imageId, Validate.body(req, updateImageSchema)))
  }

  deleteImage = async (req: Request, res: Response) => {
    await this.products.deleteImage(Validate.params(req, imageParamsSchema).imageId)
    res.status(204).end()
  }
}
