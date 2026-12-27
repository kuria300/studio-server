import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { TestApi } from './helpers.js'

const api = new TestApi()
let product: Awaited<ReturnType<TestApi['firstProduct']>>

beforeAll(async () => {
  product = await api.firstProduct()
})

afterAll(async () => {
  await TestApi.cleanup()
  await TestApi.disconnect()
})

describe('cart', () => {
  it('requires a session', async () => {
    await api.request().get('/api/v1/cart').expect(401)
  })

  it('adds, updates and removes an item with correct totals', async () => {
    const { agent } = await api.signedInCustomer()
    const variant = product.variants[0]

    const added = await agent.post('/api/v1/cart/items').send({ variantId: variant.id, quantity: 2 }).expect(200)
    expect(added.body.count).toBe(2)
    expect(added.body.subtotal).toBe(added.body.items[0].product.price * 2)

    const itemId = added.body.items[0].id
    const updated = await agent.patch(`/api/v1/cart/items/${itemId}`).send({ quantity: 3 }).expect(200)
    expect(updated.body.count).toBe(3)

    await agent.delete(`/api/v1/cart/items/${itemId}`).expect(204)
    const empty = await agent.get('/api/v1/cart').expect(200)
    expect(empty.body).toMatchObject({ items: [], count: 0, subtotal: 0 })
  })

  it('refuses quantities above stock with 409', async () => {
    const { agent } = await api.signedInCustomer()
    const variant = product.variants[0]
    // A single request is capped at 20 by validation, so build up past the stock in steps.
    let quantity = 0
    let status = 200
    while (status === 200 && quantity <= variant.stock) {
      const res = await agent.post('/api/v1/cart/items').send({ variantId: variant.id, quantity: 20 })
      status = res.status
      if (status === 200) quantity += 20
    }
    expect(status).toBe(409)
  })

  it.each([
    ['quantity 0', { quantity: 0 }],
    ['quantity 21', { quantity: 21 }],
    ['a bad variant id', { variantId: 'not-a-cuid', quantity: 1 }],
    ['an unknown field', { quantity: 1, price: 1 }],
  ])('rejects %s with 422', async (_label, patch) => {
    const { agent } = await api.signedInCustomer()
    const res = await agent
      .post('/api/v1/cart/items')
      .send({ variantId: product.variants[0].id, ...patch })
      .expect(422)
    expect(res.body.error.code).toBe('VALIDATION_ERROR')
  })

  it('merges a guest cart even when it races the first cart read', async () => {
    const { agent } = await api.signedInCustomer()
    const items = [{ variantId: product.variants[0].id, quantity: 1 }]
    // Regression: these used to collide on carts_user_id_key (P2002) for a brand-new user.
    const [read, merge] = await Promise.all([
      agent.get('/api/v1/cart'),
      agent.post('/api/v1/cart/merge').send({ items }),
    ])
    expect(read.status).toBe(200)
    expect(merge.status).toBe(200)
    const final = await agent.get('/api/v1/cart').expect(200)
    expect(final.body.count).toBe(1)
  })
})

describe('wishlist', () => {
  it('adds, lists and removes a product', async () => {
    const { agent } = await api.signedInCustomer()
    await agent.post(`/api/v1/wishlist/${product.id}`).expect(201)
    // Adding twice is idempotent and answers 200.
    await agent.post(`/api/v1/wishlist/${product.id}`).expect(200)

    const listed = await agent.get('/api/v1/wishlist').expect(200)
    expect(listed.body.map((p: { id: string }) => p.id)).toContain(product.id)

    await agent.delete(`/api/v1/wishlist/${product.id}`).expect(204)
    const after = await agent.get('/api/v1/wishlist').expect(200)
    expect(after.body).toEqual([])
  })

  it('rejects a malformed product id with 422', async () => {
    const { agent } = await api.signedInCustomer()
    await agent.post('/api/v1/wishlist/not-a-cuid').expect(422)
  })
})
