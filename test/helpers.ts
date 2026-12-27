import 'reflect-metadata'
import { createHmac, randomUUID } from 'node:crypto'
import type { Express } from 'express'
import request from 'supertest'
import { Role } from '#prisma'
import { App } from '../src/app.js'
import { container, TOKENS } from '../src/container.js'
import type { EmailMessage, EmailSender, SendResult } from '../src/features/email/resend.client.js'
import {
  PaystackError,
  type CardCheckoutInput,
  type MpesaChargeInput,
  type MpesaChargeResult,
  type PaystackGateway,
  type PaystackTransaction,
} from '../src/features/payments/paystack.client.js'
import type { ObjectStorage } from '../src/features/storage/object-storage.js'
import { prisma } from '../src/libraries/prisma.js'
import { DependencyRegistry } from '../src/registry.js'

// Every account a test creates uses this domain, so cleanup can never touch real users.
export const TEST_EMAIL_DOMAIN = 'studio-test.local'
export const TEST_PASSWORD = 'correct-horse-42'

// Stands in for Paystack: remembers transactions in memory so tests decide what "happened".
export class FakePaystack implements PaystackGateway {
  readonly transactions = new Map<string, PaystackTransaction>()
  readonly cardCheckouts: CardCheckoutInput[] = []
  readonly mpesaCharges: MpesaChargeInput[] = []
  verifyCalls = 0
  nextChargeStatus = 'pay_offline'
  unreachable = false

  async initializeCard(input: CardCheckoutInput) {
    this.guard()
    this.cardCheckouts.push(input)
    this.transactions.set(input.reference, { status: 'abandoned', reference: input.reference, amount: input.amountCents, currency: 'KES' })
    return { authorizationUrl: `https://checkout.paystack.test/${input.reference}` }
  }

  async chargeMpesa(input: MpesaChargeInput): Promise<MpesaChargeResult> {
    this.guard()
    this.mpesaCharges.push(input)
    const status = this.nextChargeStatus
    this.transactions.set(input.reference, {
      status: status === 'pay_offline' ? 'ongoing' : status,
      reference: input.reference,
      amount: input.amountCents,
      currency: 'KES',
    })
    return { status, displayText: 'Approve the payment on your phone', message: status === 'failed' ? 'Declined by test' : undefined }
  }

  async verify(reference: string) {
    this.guard()
    this.verifyCalls += 1
    return this.transactions.get(reference) ?? null
  }

  // What Paystack's Verify would return once the customer has paid.
  pay(reference: string, overrides: Partial<PaystackTransaction> = {}) {
    const current = this.transactions.get(reference)
    if (!current) throw new Error(`no fake transaction ${reference}`)
    this.transactions.set(reference, { ...current, status: 'success', paid_at: new Date().toISOString(), ...overrides })
  }

  private guard() {
    if (this.unreachable) throw new PaystackError(503, 'Could not reach Paystack: test outage')
  }
}

// Stands in for Resend: records every message instead of sending it.
export class FakeEmailSender implements EmailSender {
  readonly sent: EmailMessage[] = []

  async send(message: EmailMessage): Promise<SendResult> {
    this.sent.push(message)
    return 'sent'
  }

  withKey(prefix: string) {
    return this.sent.filter((message) => message.idempotencyKey.startsWith(prefix))
  }
}

// Stands in for S3 / MinIO: keeps uploaded files in memory.
export class FakeStorage implements ObjectStorage {
  static readonly BASE_URL = 'http://media.studio-test.local/studio'
  readonly objects = new Map<string, { body: Buffer; contentType: string }>()
  readonly deleted: string[] = []
  configured = true

  async put(key: string, body: Buffer, contentType: string) {
    this.objects.set(key, { body, contentType })
    return `${FakeStorage.BASE_URL}/${key}`
  }

  async delete(key: string) {
    this.deleted.push(key)
    this.objects.delete(key)
  }

  keyFromUrl(url: string) {
    return url.startsWith(`${FakeStorage.BASE_URL}/`) ? url.slice(FakeStorage.BASE_URL.length + 1) : null
  }
}

export class TestApi {
  readonly paystack = new FakePaystack()
  readonly email = new FakeEmailSender()
  readonly storage = new FakeStorage()
  readonly app: Express

  // The fakes are registered before the app resolves anything, so no test can reach the real
  // Paystack, Resend or MinIO, even though vitest.config.ts sets (fake) keys for them.
  constructor() {
    DependencyRegistry.register()
    container.register(TOKENS.PaystackGateway, { useValue: this.paystack })
    container.register(TOKENS.EmailSender, { useValue: this.email })
    container.register(TOKENS.ObjectStorage, { useValue: this.storage })
    this.app = new App().build()
  }

  resolve<T>(token: symbol) {
    return container.resolve<T>(token)
  }

  // Signs a webhook body the way Paystack does (Paystack-Signature: t=..,v1=<key id>:<hex>).
  static paystackSignature(body: string, secret = process.env.PAYSTACK_WEBHOOK_SECRET ?? '', at = Math.floor(Date.now() / 1000)) {
    const hex = createHmac('sha512', secret).update(`${at}.${body}`).digest('hex')
    return `t=${at},v1=whk_test:${hex}`
  }

  agent() {
    return request.agent(this.app)
  }

  request() {
    return request(this.app)
  }

  static email(label = 'user') {
    return `${label}-${randomUUID().slice(0, 8)}@${TEST_EMAIL_DOMAIN}`
  }

  // Registers a fresh customer and returns an agent that carries its auth cookies.
  async signedInCustomer(label = 'customer') {
    const agent = this.agent()
    const email = TestApi.email(label)
    const res = await agent
      .post('/api/v1/auth/register')
      .send({ fullName: 'Test Customer', email, password: TEST_PASSWORD })
      .expect(201)
    return { agent, email, user: res.body.user as { id: string; role: string } }
  }

  // Promotes a fresh account to ADMIN, then signs in again so the token carries the new role.
  async signedInAdmin() {
    const { email } = await this.signedInCustomer('admin')
    await prisma.user.update({ where: { email }, data: { role: Role.ADMIN } })
    const agent = this.agent()
    await agent.post('/api/v1/auth/login').send({ email, password: TEST_PASSWORD }).expect(200)
    return { agent, email }
  }

  async firstProduct() {
    const res = await this.request().get('/api/v1/products/oversized-boxy-hoodie').expect(200)
    return res.body as {
      id: string
      slug: string
      variants: { id: string; colorId: string; size: string; stock: number }[]
    }
  }

  static async cleanup() {
    // Orders first: they RESTRICT user deletion (financial records). Their items cascade.
    await prisma.order.deleteMany({ where: { email: { endsWith: `@${TEST_EMAIL_DOMAIN}` } } })
    // Carts, cart items, refresh tokens and wishlist rows are removed by ON DELETE CASCADE.
    await prisma.user.deleteMany({ where: { email: { endsWith: `@${TEST_EMAIL_DOMAIN}` } } })
  }

  static async disconnect() {
    await prisma.$disconnect()
  }
}

export { prisma }
