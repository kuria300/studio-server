import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { TOKENS } from '../src/container.js'
import type { OrderSweeper } from '../src/features/orders/order.sweeper.js'
import { prisma, TestApi } from './helpers.js'

const api = new TestApi()
const suffix = randomUUID().slice(0, 8)
const PRICE = 2500
const START_STOCK = 10

let variantM: string
let variantL: string
let variantXL: string

const address = {
  deliveryOption: 'STANDARD',
  phone: '0712 345 678',
  addressLine1: 'Moi Avenue, Studio House 4th floor',
  town: 'Nairobi CBD',
  county: 'Nairobi',
}

beforeAll(async () => {
  // A dedicated product so stock assertions never depend on (or disturb) the seed catalogue.
  const category = await prisma.category.create({ data: { slug: `test-category-${suffix}`, name: 'Checkout Test' } })
  const product = await prisma.product.create({
    data: {
      slug: `test-product-${suffix}`,
      name: 'Checkout Test Tee',
      description: 'Created by checkout.test.ts',
      categoryId: category.id,
      price: PRICE,
      silhouette: 'TEE',
    },
  })
  const color = await prisma.productColor.create({ data: { productId: product.id, name: 'Test Black', hex: '#111111' } })
  const make = (size: string, stock: number) =>
    prisma.productVariant.create({
      data: { productId: product.id, colorId: color.id, size, stock, sku: `TEST-${suffix}-${size}` },
    })
  variantM = (await make('M', START_STOCK)).id
  variantL = (await make('L', 1)).id
  variantXL = (await make('XL', START_STOCK)).id
})

afterAll(async () => {
  await TestApi.cleanup()
  await prisma.product.deleteMany({ where: { slug: { startsWith: 'test-product-' } } })
  await prisma.category.deleteMany({ where: { slug: { startsWith: 'test-category-' } } })
  await TestApi.disconnect()
})

beforeEach(async () => {
  await prisma.productVariant.update({ where: { id: variantM }, data: { stock: START_STOCK } })
  await prisma.productVariant.update({ where: { id: variantXL }, data: { stock: START_STOCK } })
})

type Agent = Awaited<ReturnType<TestApi['signedInCustomer']>>['agent']

async function customerWithBag(variantId: string, quantity: number) {
  const customer = await api.signedInCustomer('buyer')
  await customer.agent.post('/api/v1/cart/items').send({ variantId, quantity }).expect(200)
  return customer
}

function checkout(agent: Agent, overrides: Record<string, unknown> = {}) {
  return agent.post('/api/v1/checkout').send({ paymentMethod: 'MPESA', ...address, ...overrides })
}

async function stockOf(variantId: string) {
  return (await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } })).stock
}

async function orderByNumber(number: string) {
  return prisma.order.findUniqueOrThrow({ where: { number } })
}

function webhook(body: object, signature?: string) {
  const raw = JSON.stringify(body)
  return api
    .request()
    .post('/api/v1/payments/paystack/webhook')
    .set('Content-Type', 'application/json')
    .set('Paystack-Signature', signature ?? TestApi.paystackSignature(raw))
    .send(raw)
}

describe('checkout options', () => {
  it('describes the delivery rule and the counties without signing in', async () => {
    const res = await api.request().get('/api/v1/checkout/options').expect(200)
    expect(res.body.paymentsAvailable).toBe(true)
    expect(res.body.counties).toHaveLength(47)
    expect(res.body.delivery.freeDeliveryThreshold).toBe(7500)
    expect(res.body.delivery.options).toEqual([
      expect.objectContaining({ id: 'STANDARD', fee: 500, freeFrom: 7500 }),
      expect.objectContaining({ id: 'NEXT_DAY', fee: 2000, freeFrom: null }),
    ])
  })
})

describe('starting a checkout', () => {
  it('requires a session', async () => {
    const res = await api.request().post('/api/v1/checkout').send({ paymentMethod: 'MPESA', ...address }).expect(401)
    expect(res.body.error.code).toBe('UNAUTHENTICATED')
  })

  it('rejects prices sent by the client, bad phones and unknown counties', async () => {
    const { agent } = await customerWithBag(variantM, 1)
    const withTotal = await checkout(agent, { total: 1 }).expect(422)
    expect(withTotal.body.error.details[0].message).toMatch(/Unrecognized key/)
    await checkout(agent, { phone: '0812 345 678' }).expect(422)
    await checkout(agent, { county: 'Atlantis' }).expect(422)
    expect(await stockOf(variantM)).toBe(START_STOCK)
  })

  it('refuses an empty bag', async () => {
    const { agent } = await api.signedInCustomer()
    const res = await checkout(agent).expect(422)
    expect(res.body.error.code).toBe('CART_EMPTY')
  })

  it('prices on the server, reserves stock and sends an M-Pesa prompt to the normalised phone', async () => {
    const { agent } = await customerWithBag(variantM, 1)
    const res = await checkout(agent).expect(201)

    expect(res.body.order).toMatchObject({
      status: 'PENDING_PAYMENT',
      subtotal: PRICE,
      deliveryFee: 500,
      total: PRICE + 500,
      currency: 'KES',
      shipping: expect.objectContaining({ phone: '+254712345678', county: 'Nairobi' }),
    })
    expect(res.body.order.number).toMatch(/^ST-[0-9A-Z]{8}$/)
    expect(res.body.order).not.toHaveProperty('paymentReference')
    expect(res.body.payment).toMatchObject({ method: 'MPESA', status: 'pay_offline' })

    const charge = api.paystack.mpesaCharges.at(-1)
    expect(charge).toMatchObject({ amountCents: (PRICE + 500) * 100, phone: '+254712345678' })
    expect(await stockOf(variantM)).toBe(START_STOCK - 1)
  })

  it('makes standard delivery free from KSh 7,500 and charges next-day on every order', async () => {
    const atThreshold = await customerWithBag(variantM, 3)
    const free = await checkout(atThreshold.agent).expect(201)
    expect(free.body.order).toMatchObject({ subtotal: 7500, deliveryFee: 0, total: 7500 })

    const nextDay = await customerWithBag(variantXL, 3)
    const paid = await checkout(nextDay.agent, { deliveryOption: 'NEXT_DAY' }).expect(201)
    expect(paid.body.order).toMatchObject({ subtotal: 7500, deliveryFee: 2000, total: 9500 })
  })

  it('sends card payments to the Paystack hosted page with a return URL to the shop', async () => {
    const { agent } = await customerWithBag(variantM, 1)
    const res = await checkout(agent, { paymentMethod: 'CARD' }).expect(201)
    expect(res.body.payment.method).toBe('CARD')
    expect(res.body.payment.authorizationUrl).toMatch(/^https:\/\/checkout\.paystack\.test\//)
    expect(api.paystack.cardCheckouts.at(-1)?.callbackUrl).toBe(
      `http://shop.studio-test.local/checkout/complete?order=${res.body.order.number}`,
    )
  })

  it('cancels the previous unpaid attempt and hands its stock back', async () => {
    const { agent } = await customerWithBag(variantM, 2)
    const first = await checkout(agent).expect(201)
    expect(await stockOf(variantM)).toBe(START_STOCK - 2)

    const second = await checkout(agent, { paymentMethod: 'CARD' }).expect(201)
    expect((await orderByNumber(first.body.order.number)).status).toBe('CANCELLED')
    expect((await orderByNumber(second.body.order.number)).status).toBe('PENDING_PAYMENT')
    expect(await stockOf(variantM)).toBe(START_STOCK - 2)
  })

  it('gives the last item to exactly one of two shoppers racing for it', async () => {
    const [a, b] = await Promise.all([customerWithBag(variantL, 1), customerWithBag(variantL, 1)])
    const results = await Promise.all([checkout(a.agent), checkout(b.agent)])
    const statuses = results.map((res) => res.status).sort()
    expect(statuses).toEqual([201, 409])
    expect(results.find((res) => res.status === 409)?.body.error.code).toBe('INSUFFICIENT_STOCK')
    expect(await stockOf(variantL)).toBe(0)
  })

  it('hands stock back when M-Pesa declines straight away', async () => {
    const { agent } = await customerWithBag(variantM, 1)
    api.paystack.nextChargeStatus = 'failed'
    try {
      const res = await checkout(agent).expect(402)
      expect(res.body.error.code).toBe('PAYMENT_DECLINED')
    } finally {
      api.paystack.nextChargeStatus = 'pay_offline'
    }
    expect(await stockOf(variantM)).toBe(START_STOCK)
  })

  it('hands stock back when Paystack cannot be reached', async () => {
    const { agent } = await customerWithBag(variantM, 1)
    api.paystack.unreachable = true
    try {
      const res = await checkout(agent).expect(502)
      expect(res.body.error.code).toBe('PAYMENT_PROVIDER_ERROR')
    } finally {
      api.paystack.unreachable = false
    }
    expect(await stockOf(variantM)).toBe(START_STOCK)
  })
})

describe('Paystack webhook', () => {
  it('rejects a bad signature, a stale timestamp and an unsigned request', async () => {
    const body = { event: 'charge.success', data: { reference: 'nope' } }
    await webhook(body, 't=1,v1=whk_test:deadbeef').expect(401)
    const raw = JSON.stringify(body)
    const stale = TestApi.paystackSignature(raw, undefined, Math.floor(Date.now() / 1000) - 600)
    await webhook(body, stale).expect(401)
    await api.request().post('/api/v1/payments/paystack/webhook').set('Content-Type', 'application/json').send(raw).expect(401)
  })

  it('answers 200 to events it does not act on', async () => {
    await webhook({ event: 'transfer.success', data: {} }).expect(200)
  })

  it('marks the order paid once, empties the bag and emails once, even when the event repeats', async () => {
    const { agent } = await customerWithBag(variantM, 2)
    const res = await checkout(agent).expect(201)
    const order = await orderByNumber(res.body.order.number)

    api.paystack.pay(order.paymentReference)
    const event = { event: 'charge.success', data: { reference: order.paymentReference } }
    await webhook(event).expect(200)
    await webhook(event).expect(200)

    const paid = await orderByNumber(order.number)
    expect(paid.status).toBe('PAID')
    expect(paid.paidAt).not.toBeNull()
    expect(await stockOf(variantM)).toBe(START_STOCK - 2)
    const bag = await agent.get('/api/v1/cart').expect(200)
    expect(bag.body.items).toHaveLength(0)

    expect(api.email.withKey(`confirmationEmailSentAt/${order.id}`)).toHaveLength(1)
    expect(api.email.withKey(`adminAlertSentAt/${order.id}`)).toHaveLength(1)
    expect(api.email.withKey(`confirmationEmailSentAt/${order.id}`)[0]).toMatchObject({
      to: order.email,
      subject: `Order ${order.number} confirmed`,
    })
  })

  it('flags a payment for the wrong amount instead of accepting it', async () => {
    const { agent } = await customerWithBag(variantM, 1)
    const res = await checkout(agent).expect(201)
    const order = await orderByNumber(res.body.order.number)

    api.paystack.pay(order.paymentReference, { amount: 100 })
    await webhook({ event: 'charge.success', data: { reference: order.paymentReference } }).expect(200)

    expect((await orderByNumber(order.number)).status).toBe('NEEDS_REVIEW')
    expect(api.email.withKey(`confirmationEmailSentAt/${order.id}`)).toHaveLength(0)
    expect(api.email.withKey(`adminAlertSentAt/${order.id}`)[0]?.subject).toBe(`Order ${order.number} needs review`)
  })
})

describe('reservations and late payments', () => {
  const sweeper = () => api.resolve<OrderSweeper>(TOKENS.OrderSweeper)
  const expire = (number: string) =>
    prisma.order.update({ where: { number }, data: { reservedUntil: new Date(Date.now() - 1000) } })

  it('expires an unpaid order and hands its stock back', async () => {
    const { agent } = await customerWithBag(variantM, 3)
    const res = await checkout(agent).expect(201)
    await expire(res.body.order.number)

    await sweeper().run()
    expect((await orderByNumber(res.body.order.number)).status).toBe('EXPIRED')
    expect(await stockOf(variantM)).toBe(START_STOCK)
  })

  it('marks an expired order paid when the payment lands later and the stock is still there', async () => {
    const { agent } = await customerWithBag(variantM, 2)
    const res = await checkout(agent).expect(201)
    const order = await orderByNumber(res.body.order.number)
    await expire(order.number)
    await sweeper().run()
    expect(await stockOf(variantM)).toBe(START_STOCK)

    api.paystack.pay(order.paymentReference)
    await webhook({ event: 'charge.success', data: { reference: order.paymentReference } }).expect(200)
    expect((await orderByNumber(order.number)).status).toBe('PAID')
    expect(await stockOf(variantM)).toBe(START_STOCK - 2)
  })

  it('flags a late payment for review when the stock was sold in the meantime', async () => {
    const { agent } = await customerWithBag(variantXL, 2)
    const res = await checkout(agent).expect(201)
    const order = await orderByNumber(res.body.order.number)
    await expire(order.number)
    await sweeper().run()
    await prisma.productVariant.update({ where: { id: variantXL }, data: { stock: 1 } })

    api.paystack.pay(order.paymentReference)
    await webhook({ event: 'charge.success', data: { reference: order.paymentReference } }).expect(200)
    expect((await orderByNumber(order.number)).status).toBe('NEEDS_REVIEW')
    expect(await stockOf(variantXL)).toBe(1)
  })

  it('confirms through the status poll even without a webhook', async () => {
    const { agent } = await customerWithBag(variantM, 1)
    const res = await checkout(agent).expect(201)
    const order = await orderByNumber(res.body.order.number)

    const pending = await agent.get(`/api/v1/orders/${order.number}`).expect(200)
    expect(pending.body.status).toBe('PENDING_PAYMENT')

    api.paystack.pay(order.paymentReference)
    // The poll checks Paystack at most every 4 seconds per order.
    await new Promise((resolve) => setTimeout(resolve, 4100))
    const paid = await agent.get(`/api/v1/orders/${order.number}`).expect(200)
    expect(paid.body.status).toBe('PAID')
  })
})

describe('order history and admin fulfilment', () => {
  async function paidOrder() {
    const customer = await customerWithBag(variantM, 1)
    const res = await checkout(customer.agent).expect(201)
    const order = await orderByNumber(res.body.order.number)
    api.paystack.pay(order.paymentReference)
    await webhook({ event: 'charge.success', data: { reference: order.paymentReference } }).expect(200)
    return { ...customer, order }
  }

  it('shows customers only their own orders', async () => {
    const mine = await paidOrder()
    const other = await api.signedInCustomer('other')

    const list = await mine.agent.get('/api/v1/orders').expect(200)
    expect(list.body.items.map((item: { number: string }) => item.number)).toEqual([mine.order.number])

    await other.agent.get(`/api/v1/orders/${mine.order.number}`).expect(404)
    const otherList = await other.agent.get('/api/v1/orders').expect(200)
    expect(otherList.body.total).toBe(0)
  })

  it('lets an admin ship then deliver, emailing the customer when it ships', async () => {
    const { order } = await paidOrder()
    const admin = await api.signedInAdmin()

    const listed = await admin.agent.get('/api/v1/admin/orders').query({ q: order.number }).expect(200)
    expect(listed.body.items[0]).toMatchObject({ number: order.number, paymentReference: order.paymentReference })

    await admin.agent.patch(`/api/v1/admin/orders/${order.id}/status`).send({ status: 'DELIVERED' }).expect(409)
    const shipped = await admin.agent.patch(`/api/v1/admin/orders/${order.id}/status`).send({ status: 'SHIPPED' }).expect(200)
    expect(shipped.body.status).toBe('SHIPPED')
    expect(api.email.withKey(`shippedEmailSentAt/${order.id}`)).toHaveLength(1)

    const delivered = await admin.agent.patch(`/api/v1/admin/orders/${order.id}/status`).send({ status: 'DELIVERED' }).expect(200)
    expect(delivered.body.deliveredAt).not.toBeNull()
    await admin.agent.patch(`/api/v1/admin/orders/${order.id}/status`).send({ status: 'SHIPPED' }).expect(409)
  })

  it('keeps admin orders away from customers', async () => {
    const { agent } = await api.signedInCustomer()
    await agent.get('/api/v1/admin/orders').expect(403)
  })
})

describe('welcome email', () => {
  it('is sent once after registering', async () => {
    const { user } = await api.signedInCustomer('welcome')
    // Sign-up does not wait for the email, so give it a moment.
    for (let i = 0; i < 20 && api.email.withKey(`welcome/${user.id}`).length === 0; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    expect(api.email.withKey(`welcome/${user.id}`)).toHaveLength(1)
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } })
    expect(stored.welcomeEmailSentAt).not.toBeNull()
  })
})
