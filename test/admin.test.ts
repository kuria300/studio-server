import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import { prisma, TestApi } from './helpers.js'

const api = new TestApi()
const suffix = randomUUID().slice(0, 8)
const categorySlug = `test-category-${suffix}`
const productSlug = `test-product-${suffix}`

afterAll(async () => {
  // Products first: they reference the category.
  await prisma.product.deleteMany({ where: { slug: { startsWith: 'test-product-' } } })
  await prisma.category.deleteMany({ where: { slug: { startsWith: 'test-category-' } } })
  await TestApi.cleanup()
  await TestApi.disconnect()
})

describe('admin access', () => {
  it('answers 401 without a session', async () => {
    const res = await api.request().get('/api/v1/admin/products').expect(401)
    expect(res.body.error.code).toBe('UNAUTHENTICATED')
  })

  it('answers 403 for a customer', async () => {
    const { agent } = await api.signedInCustomer()
    const res = await agent.get('/api/v1/admin/products').expect(403)
    expect(res.body.error.code).toBe('FORBIDDEN')
  })
})

describe('admin catalog management', () => {
  it('creates a category, a product, a colour, a variant and an image, then cleans up', async () => {
    const { agent } = await api.signedInAdmin()

    const category = await agent
      .post('/api/v1/admin/categories')
      .send({ slug: categorySlug, name: 'Test Category' })
      .expect(201)

    const created = await agent
      .post('/api/v1/admin/products')
      .send({
        slug: productSlug,
        name: 'Test Product',
        description: 'Created by the API test suite',
        categoryId: category.body.id,
        price: 4200,
        silhouette: 'TEE',
        isActive: false,
      })
      .expect(201)
    const productId: string = created.body.id

    const color = await agent
      .post(`/api/v1/admin/products/${productId}/colors`)
      .send({ name: 'Test Black', hex: '#111111' })
      .expect(201)

    await agent
      .post(`/api/v1/admin/products/${productId}/variants`)
      .send({ colorId: color.body.id, size: 'M', sku: `test-${suffix}-m`, stock: 3 })
      .expect(201)

    await agent
      .post(`/api/v1/admin/products/${productId}/images`)
      .send({ url: '/img/hoodie-olive.jpg', alt: 'Test image' })
      .expect(201)

    const fetched = await agent.get(`/api/v1/admin/products/${productId}`).expect(200)
    expect(fetched.body).toMatchObject({ slug: productSlug, price: 4200 })

    // Inactive products stay out of the public catalogue.
    await api.request().get(`/api/v1/products/${productSlug}`).expect(404)

    await agent.patch(`/api/v1/admin/products/${productId}`).send({ price: 3900 }).expect(200)
    await agent.delete(`/api/v1/admin/products/${productId}`).expect(204)
    await agent.delete(`/api/v1/admin/categories/${category.body.id}`).expect(204)
  })

  it.each([
    ['a compareAtPrice not above price', { compareAtPrice: 100, price: 4200 }],
    ['an unknown silhouette', { silhouette: 'SOCK' }],
    ['an unknown field', { featured: true }],
  ])('rejects a product with %s', async (_label, patch) => {
    const { agent } = await api.signedInAdmin()
    const categories = await api.request().get('/api/v1/categories').expect(200)
    const res = await agent
      .post('/api/v1/admin/products')
      .send({
        slug: `test-product-invalid-${randomUUID().slice(0, 8)}`,
        name: 'Invalid',
        description: 'Should never be stored',
        categoryId: categories.body[0].id,
        price: 4200,
        silhouette: 'TEE',
        ...patch,
      })
      .expect(422)
    expect(res.body.error.code).toBe('VALIDATION_ERROR')
  })

  it('rejects a colour with a bad hex value', async () => {
    const { agent } = await api.signedInAdmin()
    const product = await api.firstProduct()
    await agent.post(`/api/v1/admin/products/${product.id}/colors`).send({ name: 'Bad', hex: 'red' }).expect(422)
  })
})
