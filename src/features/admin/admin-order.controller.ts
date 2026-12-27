import type { Request, Response } from 'express'
import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import { Validate } from '../../middleware/validate.js'
import type { AdminOrderService } from './admin-order.service.js'
import { adminOrderListQuerySchema, adminOrderStatusSchema, idParamsSchema } from './admin.schemas.js'

@injectable()
export class AdminOrderController {
  constructor(@inject(TOKENS.AdminOrderService) private readonly orders: AdminOrderService) {}

  list = async (req: Request, res: Response) => {
    res.json(await this.orders.list(Validate.query(req, adminOrderListQuerySchema)))
  }

  get = async (req: Request, res: Response) => {
    const { id } = Validate.params(req, idParamsSchema)
    res.json(await this.orders.get(id))
  }

  updateStatus = async (req: Request, res: Response) => {
    const { id } = Validate.params(req, idParamsSchema)
    const { status } = Validate.body(req, adminOrderStatusSchema)
    res.json(await this.orders.updateStatus(id, status))
  }
}
