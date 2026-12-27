import { inject, injectable } from 'tsyringe'
import { DeliveryOption } from '#prisma'
import { TOKENS } from '../../container.js'
import { AppError } from '../../utilities/app-error.js'
import type { AppConfig } from '../../utilities/config.js'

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
