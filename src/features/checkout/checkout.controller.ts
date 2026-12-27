import type { Request, Response } from 'express'
import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import { Validate } from '../../middleware/validate.js'
import { CurrentUser } from '../../utilities/current-user.js'
import { startCheckoutSchema } from './checkout.schemas.js'
import type { CheckoutService } from './checkout.service.js'

@injectable()
export class CheckoutController {
  constructor(@inject(TOKENS.CheckoutService) private readonly checkout: CheckoutService) {}

  options = (_req: Request, res: Response) => {
    res.json(this.checkout.options())
  }

  start = async (req: Request, res: Response) => {
    const result = await this.checkout.start(CurrentUser.of(req).id, Validate.body(req, startCheckoutSchema))
    res.status(201).json(result)
  }
}
