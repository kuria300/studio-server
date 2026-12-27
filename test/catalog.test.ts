import { afterAll, describe, expect, it } from 'vitest'
import { TestApi } from './helpers.js'

const api = new TestApi()

interface ListItem {
  slug: string
  price: number
  compareAtPrice: number | null
  category: { slug: string }
  colors: { name: string }[]
}

afterAll(async () => {
  await TestApi.disconnect()
})

describe('catalog', () => {
  it('reports health', async () => {
    const res = await api.request().get('/api/v1/health').expect(200)
    expect(res.body).toEqual({ status: 'ok' })
  })

  it('lists categories with product counts', async () => {
    const res = await api.request().get('/api/v1/categories').expect(200)
    expect(res.body.length).toBeGreaterThan(0)
    for (const category of res.body) {
      expect(category).toMatchObject({ slug: expect.any(String), name: expect.any(String), productCount: expect.any(Number) })
    }
  })

  it('paginates products', async () => {
    const res = await api.request().get('/api/v1/products?limit=2&page=1').expect(200)
    expect(res.body).toMatchObject({ page: 1, limit: 2, total: expect.any(Number) })
    expect(res.body.items).toHaveLength(2)
  })

  it('filters by category', async () => {
    const res = await api.request().get('/api/v1/products?category=hoodies').expect(200)
    expect(res.body.items.length).toBeGreaterThan(0)
    expect(res.body.items.every((p: ListItem) => p.category.slug === 'hoodies')).toBe(true)
  })

  it('filters on-sale items', async () => {
    const res = await api.request().get('/api/v1/products?onSale=true').expect(200)
    expect(res.body.items.every((p: ListItem) => p.compareAtPrice !== null && p.compareAtPrice > p.price)).toBe(true)
  })

  it('sorts by price both ways', async () => {
    const asc = await api.request().get('/api/v1/products?sort=price_asc&limit=60').expect(200)
    const prices = asc.body.items.map((p: ListItem) => p.price)
    expect(prices).toEqual([...prices].sort((a, b) => a - b))

    const desc = await api.request().get('/api/v1/products?sort=price_desc&limit=60').expect(200)
    const descPrices = desc.body.items.map((p: ListItem) => p.price)
    expect(descPrices).toEqual([...descPrices].sort((a, b) => b - a))
  })

  it('filters by price range', async () => {
    const res = await api.request().get('/api/v1/products?minPrice=5000&maxPrice=12000&limit=60').expect(200)
    expect(res.body.items.every((p: ListItem) => p.price >= 5000 && p.price <= 12000)).toBe(true)
  })

  it.each([
    ['minPrice above maxPrice', 'minPrice=9000&maxPrice=100'],
    ['an unknown sort', 'sort=cheapest'],
    ['a limit over 60', 'limit=500'],
    ['a search over 100 characters', `q=${'a'.repeat(101)}`],
  ])('rejects %s with 422', async (_label, query) => {
    const res = await api.request().get(`/api/v1/products?${query}`).expect(422)
    expect(res.body.error.code).toBe('VALIDATION_ERROR')
  })

  it('returns a product with variants, sizes and related items', async () => {
    const res = await api.request().get('/api/v1/products/oversized-boxy-hoodie').expect(200)
    expect(res.body).toMatchObject({ slug: 'oversized-boxy-hoodie', price: expect.any(Number) })
    expect(res.body.variants.length).toBeGreaterThan(0)
    expect(Array.isArray(res.body.sizes)).toBe(true)
    expect(Array.isArray(res.body.related)).toBe(true)
  })

  it('answers an unknown product with 404 PRODUCT_NOT_FOUND', async () => {
    const res = await api.request().get('/api/v1/products/does-not-exist').expect(404)
    expect(res.body.error.code).toBe('PRODUCT_NOT_FOUND')
  })

  it('answers an unknown route with 404 in the error envelope', async () => {
    const res = await api.request().get('/api/v1/nope/nope').expect(404)
    expect(res.body.error).toMatchObject({ code: expect.any(String), message: expect.any(String) })
  })
})
