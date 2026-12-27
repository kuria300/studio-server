import type { Prisma } from '#prisma'

export type OrderWithItems = Prisma.OrderGetPayload<{ include: { items: true } }>

export interface RenderedEmail {
  subject: string
  html: string
  text: string
}

const SHOP_NAME = 'Studio Apparel'
const DELIVERY_LABEL = { STANDARD: 'Standard delivery (2–3 business days)', NEXT_DAY: 'Next-day delivery' } as const
const METHOD_LABEL = { MPESA: 'M-Pesa', CARD: 'Card' } as const

// Plain HTML with inline styles: email clients ignore <style> blocks and external CSS.
// Every value that came from a customer or an admin goes through escape().
export class EmailTemplates {
  constructor(private readonly siteUrl: string) {}

  welcome(user: { fullName: string }): RenderedEmail {
    const name = EmailTemplates.firstName(user.fullName)
    return {
      subject: `Welcome to ${SHOP_NAME}`,
      html: this.layout(
        `Welcome, ${this.escape(name)}`,
        `<p style="margin:0 0 16px">Your account is ready. Your bag and wishlist now follow you across devices, and your orders will show up under your account.</p>
         ${this.button('Start shopping', `${this.siteUrl}/shop`)}`,
      ),
      text: `Welcome, ${name}\n\nYour account is ready. Your bag and wishlist now follow you across devices, and your orders will show up under your account.\n\nStart shopping: ${this.siteUrl}/shop\n`,
    }
  }

  orderConfirmation(order: OrderWithItems): RenderedEmail {
    const name = EmailTemplates.firstName(order.fullName)
    const link = `${this.siteUrl}/account/orders/${encodeURIComponent(order.number)}`
    return {
      subject: `Order ${order.number} confirmed`,
      html: this.layout(
        `Thanks, ${this.escape(name)}. Your order is confirmed.`,
        `<p style="margin:0 0 16px">We received your payment by ${METHOD_LABEL[order.paymentMethod]} and are getting your order ready. We'll email you again when it ships.</p>
         ${this.orderSummaryHtml(order)}
         ${this.addressHtml(order)}
         ${this.button('View your order', link)}`,
      ),
      text: [
        `Thanks, ${name}. Your order is confirmed.`,
        '',
        `We received your payment by ${METHOD_LABEL[order.paymentMethod]} and are getting your order ready.`,
        '',
        this.orderSummaryText(order),
        '',
        this.addressText(order),
        '',
        `View your order: ${link}`,
      ].join('\n'),
    }
  }

  shipped(order: OrderWithItems): RenderedEmail {
    const name = EmailTemplates.firstName(order.fullName)
    const link = `${this.siteUrl}/account/orders/${encodeURIComponent(order.number)}`
    return {
      subject: `Order ${order.number} is on its way`,
      html: this.layout(
        `Good news, ${this.escape(name)}. Your order has shipped.`,
        `<p style="margin:0 0 16px">${DELIVERY_LABEL[order.deliveryOption]} to the address below.</p>
         ${this.addressHtml(order)}
         ${this.button('View your order', link)}`,
      ),
      text: [
        `Good news, ${name}. Your order has shipped.`,
        '',
        `${DELIVERY_LABEL[order.deliveryOption]} to:`,
        this.addressText(order),
        '',
        `View your order: ${link}`,
      ].join('\n'),
    }
  }

  // One alert per order: "new order" when it was paid, "needs review" when a payment
  // arrived for stock that was gone or for the wrong amount.
  adminAlert(order: OrderWithItems): RenderedEmail {
    const review = order.status === 'NEEDS_REVIEW'
    const heading = review
      ? `Order ${order.number} needs review`
      : `New order ${order.number}: KSh ${EmailTemplates.money(order.total)}`
    const reason = review
      ? 'Paystack confirmed a payment, but the stock was no longer available or the amount did not match. Check the Paystack dashboard, then restock or refund.'
      : `Paid by ${METHOD_LABEL[order.paymentMethod]}. ${DELIVERY_LABEL[order.deliveryOption]}.`
    const link = `${this.siteUrl}/admin/orders/${encodeURIComponent(order.id)}`
    return {
      subject: heading,
      html: this.layout(
        this.escape(heading),
        `<p style="margin:0 0 16px">${this.escape(reason)}</p>
         <p style="margin:0 0 16px">${this.escape(order.fullName)} · ${this.escape(order.email)} · ${this.escape(order.phone)}<br>Paystack reference: ${this.escape(order.paymentReference)}</p>
         ${this.orderSummaryHtml(order)}
         ${this.addressHtml(order)}
         ${this.button('Open in admin', link)}`,
      ),
      text: [
        heading,
        '',
        reason,
        `${order.fullName} · ${order.email} · ${order.phone}`,
        `Paystack reference: ${order.paymentReference}`,
        '',
        this.orderSummaryText(order),
        '',
        this.addressText(order),
        '',
        `Open in admin: ${link}`,
      ].join('\n'),
    }
  }

  static money(amount: number) {
    return new Intl.NumberFormat('en-KE').format(amount)
  }

  private static firstName(fullName: string) {
    return fullName.trim().split(/\s+/)[0] || 'there'
  }

  private orderSummaryHtml(order: OrderWithItems) {
    const rows = order.items
      .map(
        (item) => `<tr>
          <td style="padding:8px 0;border-bottom:1px solid #eee">${this.escape(item.productName)}<br>
            <span style="color:#6e6e73;font-size:13px">${this.escape(item.colorName)} · ${this.escape(item.size)} · Qty ${item.quantity}</span></td>
          <td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">KSh ${EmailTemplates.money(item.lineTotal)}</td>
        </tr>`,
      )
      .join('')
    const delivery = order.deliveryFee === 0 ? 'Free' : `KSh ${EmailTemplates.money(order.deliveryFee)}`
    return `<p style="margin:0 0 8px;font-weight:600">Order ${this.escape(order.number)}</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:15px;margin:0 0 16px">
        ${rows}
        <tr><td style="padding:8px 0;color:#6e6e73">Subtotal</td><td style="padding:8px 0;text-align:right">KSh ${EmailTemplates.money(order.subtotal)}</td></tr>
        <tr><td style="padding:0 0 8px;color:#6e6e73">${DELIVERY_LABEL[order.deliveryOption]}</td><td style="padding:0 0 8px;text-align:right">${delivery}</td></tr>
        <tr><td style="padding:8px 0;border-top:1px solid #1d1d1f;font-weight:600">Total</td><td style="padding:8px 0;border-top:1px solid #1d1d1f;text-align:right;font-weight:600">KSh ${EmailTemplates.money(order.total)}</td></tr>
      </table>`
  }

  private orderSummaryText(order: OrderWithItems) {
    const lines = order.items.map(
      (item) =>
        `- ${item.productName} (${item.colorName}, ${item.size}) x${item.quantity}: KSh ${EmailTemplates.money(item.lineTotal)}`,
    )
    const delivery = order.deliveryFee === 0 ? 'Free' : `KSh ${EmailTemplates.money(order.deliveryFee)}`
    return [
      `Order ${order.number}`,
      ...lines,
      `Subtotal: KSh ${EmailTemplates.money(order.subtotal)}`,
      `${DELIVERY_LABEL[order.deliveryOption]}: ${delivery}`,
      `Total: KSh ${EmailTemplates.money(order.total)}`,
    ].join('\n')
  }

  private addressHtml(order: OrderWithItems) {
    const parts = [order.fullName, order.addressLine1, order.addressLine2, `${order.town}, ${order.county}`, order.phone]
      .filter((part): part is string => Boolean(part))
      .map((part) => this.escape(part))
    return `<p style="margin:0 0 16px;color:#424245">${parts.join('<br>')}</p>`
  }

  private addressText(order: OrderWithItems) {
    return [order.fullName, order.addressLine1, order.addressLine2, `${order.town}, ${order.county}`, order.phone]
      .filter(Boolean)
      .join('\n')
  }

  private button(label: string, href: string) {
    return `<p style="margin:24px 0 0"><a href="${this.escape(href)}" style="display:inline-block;background:#1d1d1f;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:999px;font-size:15px">${this.escape(label)}</a></p>`
  }

  private layout(heading: string, body: string) {
    return `<!doctype html><html><body style="margin:0;padding:24px;background:#f5f5f7;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1d1d1f">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:24px;padding:32px">
          <tr><td>
            <p style="margin:0 0 24px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#6e6e73">${SHOP_NAME}</p>
            <h1 style="margin:0 0 16px;font-size:24px;line-height:1.25">${heading}</h1>
            <div style="font-size:15px;line-height:1.55">${body}</div>
          </td></tr>
        </table>
      </td></tr></table>
    </body></html>`
  }

  private escape(value: string) {
    return value
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;')
  }
}
