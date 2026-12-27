import { inject, injectable } from 'tsyringe'
import { DeliveryOption } from '#prisma'
import { TOKENS } from '../../container.js'
import { AppError } from '../../utilities/app-error.js'
import type { AppConfig } from '../../utilities/config.js'

// The shop's delivery rule, in one place: the API prices with it and the UI displays it
// (GET /checkout/options), so the bag, checkout and emails can never disagree.
//   Standard: free when the subtotal reaches FREE_DELIVERY_THRESHOLD, otherwise STANDARD_DELIVERY_FEE.
//   Next day: NEXT_DAY_DELIVERY_FEE on every order.
@injectable()
export class DeliveryPricing {
  constructor(@inject(TOKENS.Config) private readonly config: AppConfig) {}

  fee(option: DeliveryOption, subtotal: number): number {
    if (option === DeliveryOption.NEXT_DAY) return this.config.nextDayDeliveryFee
    if (subtotal >= this.config.freeDeliveryThreshold) return 0
    if (this.config.standardDeliveryFee === undefined) {
      throw new AppError(
        503,
        'DELIVERY_FEE_NOT_CONFIGURED',
        'Standard delivery for this order total is not available yet. Choose next-day delivery or add more items.',
      )
    }
    return this.config.standardDeliveryFee
  }

  describe() {
    return {
      freeDeliveryThreshold: this.config.freeDeliveryThreshold,
      options: [
        {
          id: DeliveryOption.STANDARD,
          label: 'Standard delivery',
          description: '2–3 business days',
          // null until the shop owner sets STANDARD_DELIVERY_FEE.
          fee: this.config.standardDeliveryFee ?? null,
          freeFrom: this.config.freeDeliveryThreshold,
        },
        {
          id: DeliveryOption.NEXT_DAY,
          label: 'Next-day delivery',
          description: 'Arrives the next business day',
          fee: this.config.nextDayDeliveryFee,
          freeFrom: null,
        },
      ],
    }
  }
}
