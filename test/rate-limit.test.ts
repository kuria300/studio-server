import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { TestApi as TestApiType } from './helpers.js'

let api: TestApiType
let TestApi: typeof TestApiType

// AppConfig reads the limit when the app is built, so lower it before building this file's app.
beforeAll(async () => {
  process.env.AUTH_RATE_LIMIT_MAX = '3'
  ;({ TestApi } = await import('./helpers.js'))
  api = new TestApi()
})

afterAll(async () => {
  await TestApi.disconnect()
})

describe('auth rate limiting', () => {
  it('blocks the 4th login attempt for the same email with 429 and Retry-After', async () => {
    const email = TestApi.email('limited')
    const attempt = () => api.request().post('/api/v1/auth/login').send({ email, password: 'wrong-password-1' })

    for (let i = 0; i < 3; i++) {
      expect((await attempt()).status).toBe(401)
    }
    const blocked = await attempt()
    expect(blocked.status).toBe(429)
    expect(blocked.body.error.code).toBe('RATE_LIMITED')
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0)
  })

  it('still lets a different email through from the same IP', async () => {
    const res = await api
      .request()
      .post('/api/v1/auth/login')
      .send({ email: TestApi.email('other'), password: 'wrong-password-1' })
    expect(res.status).toBe(401)
  })
})
