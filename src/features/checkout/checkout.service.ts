import { inject, injectable } from 'tsyringe'
import { OrderStatus, PaymentMethod } from '#prisma'
import { TOKENS } from '../../container.js'
import { AppError } from '../../utilities/app-error.js'
import type { AppConfig } from '../../utilities/config.js'
import type { UserRepository } from '../authentication/user.repository.js'
import type { CartRepository } from '../cart/cart.repository.js'
import type { OrderPresenter } from '../orders/order.presenter.js'
import type { OrderRecord, OrderRepository } from '../orders/order.repository.js'
import type { PaymentService } from '../payments/payment.service.js'
import { PaystackError, type PaystackGateway } from '../payments/paystack.client.js'
import { KENYA_COUNTIES, type StartCheckoutInput } from './checkout.schemas.js'
import type { CheckoutLine, CheckoutRepository } from './checkout.repository.js'
import type { DeliveryPricing } from './delivery.pricing.js'

export const RESERVATION_MINUTES = 15

export type PaymentStart =
  | { method: 'CARD'; authorizationUrl: string }
  | { method: 'MPESA'; status: string; displayText: string }

@injectable()
export class CheckoutService {
  constructor(
    @inject(TOKENS.Config) private readonly config: AppConfig,
    @inject(TOKENS.CartRepository) private readonly carts: CartRepository,
    @inject(TOKENS.UserRepository) private readonly users: UserRepository,
    @inject(TOKENS.CheckoutRepository) private readonly checkout: CheckoutRepository,
    @inject(TOKENS.OrderRepository) private readonly orders: OrderRepository,
    @inject(TOKENS.OrderPresenter) private readonly presenter: OrderPresenter,
    @inject(TOKENS.DeliveryPricing) private readonly delivery: DeliveryPricing,
    @inject(TOKENS.PaystackGateway) private readonly paystack: PaystackGateway,
    @inject(TOKENS.PaymentService) private readonly payments: PaymentService,
  ) {}

  options() {
    return {
      currency: 'KES',
      paymentsAvailable: this.config.paymentsConfigured,
      paymentMethods: [PaymentMethod.MPESA, PaymentMethod.CARD],
      reservationMinutes: RESERVATION_MINUTES,
      counties: KENYA_COUNTIES,
      delivery: this.delivery.describe(),
    }
  }

  async start(userId: string, input: StartCheckoutInput) {
    if (!this.config.paymentsConfigured) {
      throw new AppError(503, 'PAYMENTS_UNAVAILABLE', 'Online payment is not available right now. Please try again later.')
    }

    await this.settlePreviousAttempts(userId)

    const user = await this.users.findPublicById(userId)
    if (!user) throw AppError.unauthorized('UNAUTHENTICATED', 'You need to sign in')

    const lines = await this.priceCart(userId)
    // Prices come from the database, never from the request.
    const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)
    const deliveryFee = this.delivery.fee(input.deliveryOption, subtotal)

    const order = await this.checkout.reserveAndCreate(
      {
        userId,
        email: user.email,
        fullName: user.fullName,
        phone: input.phone,
        addressLine1: input.addressLine1,
        addressLine2: input.addressLine2,
        town: input.town,
        county: input.county,
        notes: input.notes,
        deliveryOption: input.deliveryOption,
        paymentMethod: input.paymentMethod,
        subtotal,
        deliveryFee,
        total: subtotal + deliveryFee,
        reservedUntil: new Date(Date.now() + RESERVATION_MINUTES * 60_000),
      },
      lines,
    )

    const payment = await this.startPayment(order)
    const current = (await this.orders.findById(order.id)) ?? order
    return { order: this.presenter.toCustomer(current), payment }
  }

  // A shopper has one open attempt at a time: an earlier pending order is checked with Paystack
  // (it may have been paid a moment ago) and otherwise cancelled, which hands its stock back.
  private async settlePreviousAttempts(userId: string) {
    for (const previous of await this.orders.findPendingForUser(userId)) {
      try {
        await this.payments.reconcile(previous, { releaseIfUnpaid: OrderStatus.CANCELLED })
      } catch (error) {
        console.error(`[checkout] could not settle ${previous.number}`, error instanceof Error ? error.message : error)
        throw new AppError(503, 'PAYMENT_CHECK_FAILED', 'We could not check your previous payment attempt. Please try again in a moment.')
      }
    }
  }

  private async priceCart(userId: string): Promise<CheckoutLine[]> {
    const cart = await this.carts.getOrCreateWithItems(userId)
    if (cart.items.length === 0) throw AppError.unprocessable('CART_EMPTY', 'Your bag is empty')

    return cart.items.map((item) => {
      const { product, color } = item.variant
      if (!product.isActive) {
        throw AppError.conflict('ITEM_UNAVAILABLE', `${product.name} is no longer available. Remove it from your bag to continue.`)
      }
      return {
        variantId: item.variant.id,
        productName: product.name,
        productSlug: product.slug,
        colorName: color.name,
        size: item.variant.size,
        sku: item.variant.sku,
        unitPrice: product.price,
        quantity: item.quantity,
      }
    })
  }

  private async applyImmediateSuccess(order: OrderRecord) {
    try {
      await this.payments.reconcile(order)
    } catch (error) {
      console.error(`[checkout] ${order.number}: charge succeeded but reconcile failed; webhook or sweeper will finish it`, error)
    }
  }

  private async startPayment(order: OrderRecord): Promise<PaymentStart> {
    const amountCents = order.total * 100
    try {
      if (order.paymentMethod === PaymentMethod.CARD) {
        const { authorizationUrl } = await this.paystack.initializeCard({
          email: order.email,
          amountCents,
          reference: order.paymentReference,
          callbackUrl: `${this.config.publicSiteUrl}/checkout/complete?order=${encodeURIComponent(order.number)}`,
          orderNumber: order.number,
        })
        return { method: 'CARD', authorizationUrl }
      }

      const charge = await this.paystack.chargeMpesa({
        email: order.email,
        amountCents,
        reference: order.paymentReference,
        phone: order.phone,
      })
      if (charge.status === 'failed') {
        await this.orders.releasePending(order.id, OrderStatus.CANCELLED)
        throw new AppError(402, 'PAYMENT_DECLINED', charge.message || 'M-Pesa declined the payment. Check the number and try again.')
      }
      // Test mode can settle immediately: apply it now instead of waiting for the webhook.
      // It never throws, so the catch below (which hands stock back) cannot run for a paid order.
      if (charge.status === 'success') await this.applyImmediateSuccess(order)
      return {
        method: 'MPESA',
        status: charge.status,
        displayText: charge.displayText || 'Check your phone and enter your M-Pesa PIN to pay.',
      }
    } catch (error) {
      if (error instanceof AppError) throw error
      // Paystack never started a payment: give the stock back straight away.
      await this.orders.releasePending(order.id, OrderStatus.CANCELLED)
      if (error instanceof PaystackError && error.isRejection) {
        throw new AppError(422, 'PAYMENT_REJECTED', `Paystack could not start the payment: ${error.message}`)
      }
      console.error(`[checkout] ${order.number}: could not start payment`, error)
      throw new AppError(502, 'PAYMENT_PROVIDER_ERROR', 'We could not reach the payment provider. Your bag is unchanged; please try again.')
    }
  }
}
