import type { Request, Response } from 'express'
import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import { Validate } from '../../middleware/validate.js'
import { CurrentUser } from '../../utilities/current-user.js'
import { orderListQuerySchema, orderNumberParamsSchema } from './orders.schemas.js'
import type { OrdersService } from './orders.service.js'

@injectable()
export class OrdersController {
  constructor(@inject(TOKENS.OrdersService) private readonly orders: OrdersService) {}

  list = async (req: Request, res: Response) => {
    const { page, limit } = Validate.query(req, orderListQuerySchema)
    res.json(await this.orders.list(CurrentUser.of(req).id, page, limit))
  }

  get = async (req: Request, res: Response) => {
    const { number } = Validate.params(req, orderNumberParamsSchema)
    res.json(await this.orders.get(CurrentUser.of(req).id, number))
  }
}
