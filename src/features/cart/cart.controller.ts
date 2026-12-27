import type { Request, Response } from 'express'
import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import { Validate } from '../../middleware/validate.js'
import { CurrentUser } from '../../utilities/current-user.js'
import { addCartItemSchema, cartItemParamsSchema, mergeCartSchema, updateCartItemSchema } from './cart.schemas.js'
import type { CartService } from './cart.service.js'

@injectable()
export class CartController {
  constructor(@inject(TOKENS.CartService) private readonly carts: CartService) {}

  get = async (req: Request, res: Response) => {
    res.json(await this.carts.getCart(CurrentUser.of(req).id))
  }

  add = async (req: Request, res: Response) => {
    res.json(await this.carts.addItem(CurrentUser.of(req).id, Validate.body(req, addCartItemSchema)))
  }

  update = async (req: Request, res: Response) => {
    const { id } = Validate.params(req, cartItemParamsSchema)
    const { quantity } = Validate.body(req, updateCartItemSchema)
    res.json(await this.carts.updateItem(CurrentUser.of(req).id, id, quantity))
  }

  remove = async (req: Request, res: Response) => {
    const { id } = Validate.params(req, cartItemParamsSchema)
    await this.carts.removeItem(CurrentUser.of(req).id, id)
    res.status(204).end()
  }

  merge = async (req: Request, res: Response) => {
    res.json(await this.carts.merge(CurrentUser.of(req).id, Validate.body(req, mergeCartSchema)))
  }
}
