import { injectable } from 'tsyringe'
import type { OrderRecord } from './order.repository.js'

// What customers see. The Paystack reference, internal ids and email markers stay server-side.
@injectable()
export class OrderPresenter {
  toCustomer(order: OrderRecord) {
    return {
      number: order.number,
      status: order.status,
      paymentMethod: order.paymentMethod,
      deliveryOption: order.deliveryOption,
      subtotal: order.subtotal,
      deliveryFee: order.deliveryFee,
      total: order.total,
      currency: order.currency,
      shipping: {
        fullName: order.fullName,
        phone: order.phone,
        addressLine1: order.addressLine1,
        addressLine2: order.addressLine2,
        town: order.town,
        county: order.county,
        notes: order.notes,
      },
      items: order.items.map((item) => ({
        productName: item.productName,
        productSlug: item.productSlug,
        colorName: item.colorName,
        size: item.size,
        sku: item.sku,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        lineTotal: item.lineTotal,
      })),
      itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
      reservedUntil: order.reservedUntil,
      createdAt: order.createdAt,
      paidAt: order.paidAt,
      shippedAt: order.shippedAt,
      deliveredAt: order.deliveredAt,
      cancelledAt: order.cancelledAt,
    }
  }

  toAdmin(order: OrderRecord) {
    return {
      ...this.toCustomer(order),
      id: order.id,
      userId: order.userId,
      email: order.email,
      paymentReference: order.paymentReference,
      emails: {
        confirmationSentAt: order.confirmationEmailSentAt,
        adminAlertSentAt: order.adminAlertSentAt,
        shippedSentAt: order.shippedEmailSentAt,
      },
    }
  }
}
