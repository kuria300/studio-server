import { Router } from 'express'
import type { Request, Response } from 'express'
import { inject, injectable } from 'tsyringe'
import { z } from 'zod'
import { container, TOKENS } from '../../container.js'
import type { AuthGuard } from '../../middleware/auth-guard.js'
import { Validate } from '../../middleware/validate.js'
import { CurrentUser } from '../../utilities/current-user.js'
import { idSchema } from '../../utilities/query-schemas.js'
import type { WishlistService } from './wishlist.service.js'

const productParamsSchema = z.object({ productId: idSchema })

@injectable()
export class WishlistController {
  constructor(@inject(TOKENS.WishlistService) private readonly wishlist: WishlistService) {}

  list = async (req: Request, res: Response) => {
    res.json(await this.wishlist.list(CurrentUser.of(req).id))
  }

  add = async (req: Request, res: Response) => {
    const { productId } = Validate.params(req, productParamsSchema)
    const { created, product } = await this.wishlist.add(CurrentUser.of(req).id, productId)
    res.status(created ? 201 : 200).json(product)
  }

  remove = async (req: Request, res: Response) => {
    const { productId } = Validate.params(req, productParamsSchema)
    await this.wishlist.remove(CurrentUser.of(req).id, productId)
    res.status(204).end()
  }
}

export class WishlistRoutes {
  build() {
    const controller = container.resolve<WishlistController>(TOKENS.WishlistController)
    const validateParams = new Validate({ params: productParamsSchema }).handle
    const router = Router()

    router.use(container.resolve<AuthGuard>(TOKENS.AuthGuard).handle)
    router.get('/', controller.list)
    router.post('/:productId', validateParams, controller.add)
    router.delete('/:productId', validateParams, controller.remove)

    return router
  }
}
