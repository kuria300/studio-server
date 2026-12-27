import { randomUUID } from 'node:crypto'
import type { Agent } from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { FakeStorage, prisma, TestApi } from './helpers.js'

const api = new TestApi()
const suffix = randomUUID().slice(0, 8)

// Only the first bytes decide the type; the rest is filler.
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)])
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 2)])
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(64, 3)])

let admin: Agent
let productId: string
let blackId: string
let otherProductColorId: string

async function createProduct(slug: string) {
  const category = await admin.post('/api/v1/admin/categories').send({ slug: `test-category-${slug}`, name: 'Test Photos' }).expect(201)
  const product = await admin
    .post('/api/v1/admin/products')
    .send({ slug: `test-product-${slug}`, name: 'Photo Test Hoodie', description: 'Created by the photo upload tests', categoryId: category.body.id, price: 3000, silhouette: 'HOODIE', isActive: false })
    .expect(201)
  const color = await admin.post(`/api/v1/admin/products/${product.body.id}/colors`).send({ name: 'Black', hex: '#111111' }).expect(201)
  return { productId: product.body.id as string, colorId: color.body.id as string }
}

const upload = (body: Buffer, type = 'image/jpeg', query = '') =>
  admin.post(`/api/v1/admin/products/${productId}/images/upload${query}`).set('Content-Type', type).send(body)

beforeAll(async () => {
  admin = (await api.signedInAdmin()).agent
  ;({ productId, colorId: blackId } = await createProduct(`photos-${suffix}`))
  otherProductColorId = (await createProduct(`photos-other-${suffix}`)).colorId
})

beforeEach(() => {
  api.storage.configured = true
})

afterAll(async () => {
  await prisma.product.deleteMany({ where: { slug: { startsWith: 'test-product-photos-' } } })
  await prisma.category.deleteMany({ where: { slug: { startsWith: 'test-category-photos-' } } })
  await TestApi.cleanup()
  await TestApi.disconnect()
})

describe('admin photo uploads', () => {
  it('stores a JPEG under the product and adds it to the product', async () => {
    const res = await upload(JPEG).expect(201)

    expect(res.body.url).toMatch(new RegExp(`^${FakeStorage.BASE_URL}/products/${productId}/[0-9a-f-]{36}\\.jpg$`))
    expect(res.body).toMatchObject({ alt: 'Photo Test Hoodie', colorId: null })
    const key = api.storage.keyFromUrl(res.body.url)!
    expect(api.storage.objects.get(key)).toEqual({ body: JPEG, contentType: 'image/jpeg' })

    const product = await admin.get(`/api/v1/admin/products/${productId}`).expect(200)
    expect(product.body.images).toEqual(expect.arrayContaining([expect.objectContaining({ id: res.body.id, url: res.body.url })]))
  })

  it('takes the alt text and colour from the query, and names PNG and WebP files by their bytes', async () => {
    const png = await upload(PNG, 'image/png', `?alt=${encodeURIComponent('Hoodie, back')}&colorId=${blackId}`).expect(201)
    expect(png.body).toMatchObject({ alt: 'Hoodie, back', colorId: blackId })
    expect(png.body.url).toMatch(/\.png$/)

    // The header says JPEG; the bytes say WebP, and the bytes win.
    const webp = await upload(WEBP, 'image/jpeg').expect(201)
    expect(webp.body.url).toMatch(/\.webp$/)
    expect(api.storage.objects.get(api.storage.keyFromUrl(webp.body.url)!)?.contentType).toBe('image/webp')
  })

  it.each([
    ['text disguised as a JPEG', Buffer.from('definitely not an image'), 'image/jpeg'],
    ['a non-image content type', JPEG, 'text/plain'],
    ['an empty body', Buffer.alloc(0), 'image/png'],
  ])('rejects %s with 415 and stores nothing', async (_label, body, type) => {
    const before = api.storage.objects.size
    const res = await upload(body, type).expect(415)
    expect(res.body.error.code).toBe('UNSUPPORTED_IMAGE')
    expect(api.storage.objects.size).toBe(before)
  })

  it('rejects files over 5 MB with 413', async () => {
    const tooBig = Buffer.concat([JPEG, Buffer.alloc(5 * 1024 * 1024)])
    const res = await upload(tooBig).expect(413)
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE')
  })

  it('rejects a colour from another product, an unknown product and bad query fields', async () => {
    const mismatch = await upload(JPEG, 'image/jpeg', `?colorId=${otherProductColorId}`).expect(422)
    expect(mismatch.body.error.code).toBe('COLOR_PRODUCT_MISMATCH')

    const missing = await admin
      .post('/api/v1/admin/products/cmissingproduct0000000000/images/upload')
      .set('Content-Type', 'image/jpeg')
      .send(JPEG)
    expect([404, 422]).toContain(missing.status)

    await upload(JPEG, 'image/jpeg', `?alt=${'x'.repeat(201)}`).expect(422)
  })

  it('answers 503 while storage is not configured', async () => {
    api.storage.configured = false
    const before = api.storage.objects.size
    const res = await upload(JPEG).expect(503)
    expect(res.body.error.code).toBe('STORAGE_NOT_CONFIGURED')
    expect(api.storage.objects.size).toBe(before)
  })

  it('replaces a photo file, keeps its details and deletes the old file', async () => {
    const original = await upload(JPEG, 'image/jpeg', `?alt=Front&colorId=${blackId}`).expect(201)
    const oldKey = api.storage.keyFromUrl(original.body.url)!

    const replaced = await admin
      .put(`/api/v1/admin/images/${original.body.id}/file`)
      .set('Content-Type', 'image/png')
      .send(PNG)
      .expect(200)

    expect(replaced.body).toMatchObject({ id: original.body.id, alt: 'Front', colorId: blackId })
    expect(replaced.body.url).not.toBe(original.body.url)
    expect(replaced.body.url).toMatch(/\.png$/)
    expect(api.storage.deleted).toContain(oldKey)
    expect(api.storage.objects.has(oldKey)).toBe(false)
  })

  it('edits alt text, colour and position, and refuses an empty edit', async () => {
    const image = await upload(JPEG).expect(201)

    const edited = await admin
      .patch(`/api/v1/admin/images/${image.body.id}`)
      .send({ alt: 'Side view', colorId: blackId, position: 4 })
      .expect(200)
    expect(edited.body).toMatchObject({ alt: 'Side view', colorId: blackId, position: 4 })

    const cleared = await admin.patch(`/api/v1/admin/images/${image.body.id}`).send({ colorId: null }).expect(200)
    expect(cleared.body.colorId).toBeNull()

    await admin.patch(`/api/v1/admin/images/${image.body.id}`).send({}).expect(422)
    await admin.patch(`/api/v1/admin/images/${image.body.id}`).send({ colorId: otherProductColorId }).expect(422)
    await admin.patch(`/api/v1/admin/images/${image.body.id}`).send({ url: 'https://elsewhere.test/x.jpg' }).expect(422)
  })

  it('deletes the file with the photo, but never seed photos or pasted URLs', async () => {
    const uploaded = await upload(JPEG).expect(201)
    const key = api.storage.keyFromUrl(uploaded.body.url)!
    await admin.delete(`/api/v1/admin/images/${uploaded.body.id}`).expect(204)
    expect(api.storage.deleted).toContain(key)

    // A seed photo lives at products/<file>, outside this product's upload folder.
    const seedLike = await admin
      .post(`/api/v1/admin/products/${productId}/images`)
      .send({ url: `${FakeStorage.BASE_URL}/products/oversized-boxy-hoodie.jpg`, alt: 'Seed photo' })
      .expect(201)
    const pasted = await admin
      .post(`/api/v1/admin/products/${productId}/images`)
      .send({ url: 'https://images.example.test/hoodie.jpg', alt: 'Pasted' })
      .expect(201)
    const deletedBefore = api.storage.deleted.length
    await admin.delete(`/api/v1/admin/images/${seedLike.body.id}`).expect(204)
    await admin.delete(`/api/v1/admin/images/${pasted.body.id}`).expect(204)
    expect(api.storage.deleted.length).toBe(deletedBefore)

    await admin.delete(`/api/v1/admin/images/${uploaded.body.id}`).expect(404)
  })

  it("removes a product's uploaded files when the product is deleted", async () => {
    const { productId: doomedId } = await createProduct(`photos-doomed-${suffix}`)
    const res = await admin
      .post(`/api/v1/admin/products/${doomedId}/images/upload`)
      .set('Content-Type', 'image/jpeg')
      .send(JPEG)
      .expect(201)
    const key = api.storage.keyFromUrl(res.body.url)!

    await admin.delete(`/api/v1/admin/products/${doomedId}`).expect(204)
    expect(api.storage.objects.has(key)).toBe(false)
  })

  it('is for admins only', async () => {
    const { agent } = await api.signedInCustomer()
    await agent.post(`/api/v1/admin/products/${productId}/images/upload`).set('Content-Type', 'image/jpeg').send(JPEG).expect(403)
    await api.request().post(`/api/v1/admin/products/${productId}/images/upload`).set('Content-Type', 'image/jpeg').send(JPEG).expect(401)
  })
})
