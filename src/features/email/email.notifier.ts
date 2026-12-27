import { inject, injectable } from 'tsyringe'
import { OrderStatus } from '#prisma'
import type { PrismaClient } from '#prisma'
import { TOKENS } from '../../container.js'
import type { AppConfig } from '../../utilities/config.js'
import { PAID_STATUSES, type EmailMarker, type OrderRecord, type OrderRepository } from '../orders/order.repository.js'
import { EmailTemplates, type RenderedEmail } from './email.templates.js'
import type { EmailSender } from './resend.client.js'

const DAY = 24 * 60 * 60 * 1000
const RETRY_BATCH = 25

// Sends each transactional email at most once. An email counts as sent only after Resend accepts
// it and its *_sent_at marker is written; until then the sweeper calls retryUnsent() every minute.
// Nothing here throws: a failed email must never fail a payment or an admin action.
@injectable()
export class EmailNotifier {
  private readonly templates: EmailTemplates

  constructor(
    @inject(TOKENS.Config) private readonly config: AppConfig,
    @inject(TOKENS.EmailSender) private readonly sender: EmailSender,
    @inject(TOKENS.OrderRepository) private readonly orders: OrderRepository,
    @inject(TOKENS.Prisma) private readonly prisma: PrismaClient,
  ) {
    this.templates = new EmailTemplates(config.publicSiteUrl)
  }

  async welcome(user: { id: string; email: string; fullName: string }) {
    await this.attempt(`welcome/${user.id}`, user.email, this.templates.welcome(user), async () => {
      await this.prisma.user.updateMany({ where: { id: user.id, welcomeEmailSentAt: null }, data: { welcomeEmailSentAt: new Date() } })
    })
  }

  // After a payment is confirmed: the receipt to the customer and the alert to the shop.
  async afterPayment(orderId: string) {
    const order = await this.load(orderId)
    if (!order) return
    await this.confirmation(order)
    await this.adminAlert(order)
  }

  async afterShipped(orderId: string) {
    const order = await this.load(orderId)
    if (order) await this.shipped(order)
  }

  // Called by the sweeper: picks up emails that failed or were skipped in the last week.
  async retryUnsent() {
    if (!this.config.emailConfigured) return
    const since = new Date(Date.now() - 7 * DAY)

    for (const order of await this.orders.findMissingEmail('confirmationEmailSentAt', PAID_STATUSES, since, RETRY_BATCH)) {
      await this.confirmation(order)
    }
    if (this.config.adminOrderEmail) {
      const alertable = [...PAID_STATUSES, OrderStatus.NEEDS_REVIEW]
      for (const order of await this.orders.findMissingEmail('adminAlertSentAt', alertable, since, RETRY_BATCH)) {
        await this.adminAlert(order)
      }
    }
    const shippedStatuses = [OrderStatus.SHIPPED, OrderStatus.DELIVERED]
    for (const order of await this.orders.findMissingEmail('shippedEmailSentAt', shippedStatuses, since, RETRY_BATCH)) {
      await this.shipped(order)
    }
    // Only recent sign-ups: accounts made before this feature existed never get a late welcome.
    const users = await this.prisma.user.findMany({
      where: { welcomeEmailSentAt: null, createdAt: { gte: new Date(Date.now() - DAY) } },
      select: { id: true, email: true, fullName: true },
      take: RETRY_BATCH,
    })
    for (const user of users) await this.welcome(user)
  }

  private async confirmation(order: OrderRecord) {
    if (!PAID_STATUSES.includes(order.status) || order.confirmationEmailSentAt) return
    await this.attemptForOrder(order, 'confirmationEmailSentAt', order.email, this.templates.orderConfirmation(order))
  }

  private async adminAlert(order: OrderRecord) {
    const to = this.config.adminOrderEmail
    const alertable = PAID_STATUSES.includes(order.status) || order.status === OrderStatus.NEEDS_REVIEW
    if (!to || !alertable || order.adminAlertSentAt) return
    await this.attemptForOrder(order, 'adminAlertSentAt', to, this.templates.adminAlert(order))
  }

  private async shipped(order: OrderRecord) {
    if (!order.shippedAt || order.shippedEmailSentAt) return
    await this.attemptForOrder(order, 'shippedEmailSentAt', order.email, this.templates.shipped(order))
  }

  private attemptForOrder(order: OrderRecord, marker: EmailMarker, to: string, email: RenderedEmail) {
    return this.attempt(`${marker}/${order.id}`, to, email, async () => {
      await this.orders.markEmailSent(order.id, marker)
    })
  }

  private async attempt(key: string, to: string, email: RenderedEmail, markSent: () => Promise<void>) {
    try {
      const result = await this.sender.send({ ...email, to, idempotencyKey: key })
      if (result === 'sent') await markSent()
    } catch (error) {
      console.error(`[email] ${key} failed; it will be retried`, error instanceof Error ? error.message : error)
    }
  }

  private async load(orderId: string) {
    try {
      return await this.orders.findById(orderId)
    } catch (error) {
      console.error(`[email] could not load order ${orderId}`, error)
      return null
    }
  }
}
