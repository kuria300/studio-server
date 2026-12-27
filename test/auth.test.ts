import { afterAll, describe, expect, it } from 'vitest'
import { TEST_PASSWORD, TestApi } from './helpers.js'

const api = new TestApi()

afterAll(async () => {
  await TestApi.cleanup()
  await TestApi.disconnect()
})

describe('auth', () => {
  it('registers, sets httpOnly cookies and returns the user without secrets', async () => {
    const email = TestApi.email()
    const res = await api
      .request()
      .post('/api/v1/auth/register')
      .send({ fullName: '  Ada Lovelace ', email: `  ${email.toUpperCase()} `, password: TEST_PASSWORD })
      .expect(201)

    expect(res.body.user).toMatchObject({ email, fullName: 'Ada Lovelace', role: 'CUSTOMER' })
    expect(res.body.user).not.toHaveProperty('passwordHash')
    const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? [])
    expect(cookies.find((c) => c.startsWith('access_token='))).toMatch(/HttpOnly/i)
    expect(cookies.find((c) => c.startsWith('refresh_token='))).toMatch(/Path=\/api\/v1\/auth/)
  })

  it('rejects a duplicate email with 409', async () => {
    const { email } = await api.signedInCustomer()
    const res = await api
      .request()
      .post('/api/v1/auth/register')
      .send({ fullName: 'Again', email, password: TEST_PASSWORD })
      .expect(409)
    expect(res.body.error.code).toBeTypeOf('string')
  })

  it('logs in, reads /me and logs out', async () => {
    const { email } = await api.signedInCustomer()
    const agent = api.agent()
    await agent.post('/api/v1/auth/login').send({ email, password: TEST_PASSWORD }).expect(200)
    const me = await agent.get('/api/v1/auth/me').expect(200)
    expect(me.body.user.email).toBe(email)

    await agent.post('/api/v1/auth/logout').expect(204)
    await agent.get('/api/v1/auth/me').expect(401)
  })

  it('returns the same 401 for a wrong password and an unknown email', async () => {
    const { email } = await api.signedInCustomer()
    const wrong = await api.request().post('/api/v1/auth/login').send({ email, password: 'not-the-password' }).expect(401)
    const unknown = await api
      .request()
      .post('/api/v1/auth/login')
      .send({ email: TestApi.email('ghost'), password: 'not-the-password' })
      .expect(401)
    expect(wrong.body.error.code).toBe(unknown.body.error.code)
  })

  it('rotates the refresh token and revokes everything when an old one is reused', async () => {
    const { agent } = await api.signedInCustomer()
    const first = await agent.post('/api/v1/auth/refresh').expect(200)
    const setCookies = ([] as string[]).concat(first.headers['set-cookie'] ?? [])
    const refreshCookie = setCookies.find((c) => c.startsWith('refresh_token='))
    expect(refreshCookie).toBeDefined()

    // Capture the rotated token, rotate once more, then replay the captured (now revoked) one.
    const rotated = refreshCookie!.split(';')[0]
    await agent.post('/api/v1/auth/refresh').expect(200)
    const replay = await api.request().post('/api/v1/auth/refresh').set('Cookie', rotated).expect(401)
    expect(replay.body.error.code).toBe('REFRESH_TOKEN_REUSED')

    // Reuse detection kills the whole family, including the agent's current token.
    await agent.post('/api/v1/auth/refresh').expect(401)
  })

  it('refuses /me without a session', async () => {
    const res = await api.request().get('/api/v1/auth/me').expect(401)
    expect(res.body).toEqual({ error: { code: 'UNAUTHENTICATED', message: expect.any(String) } })
  })
})

describe('auth validation', () => {
  const register = (body: Record<string, unknown>) => api.request().post('/api/v1/auth/register').send(body)

  it.each([
    ['a short password', { fullName: 'T', email: TestApi.email(), password: 'short' }],
    ['a password with too few distinct characters', { fullName: 'T', email: TestApi.email(), password: 'aaaabbbb' }],
    ['a password over 72 characters', { fullName: 'T', email: TestApi.email(), password: 'x1y2'.repeat(19) }],
    ['an invalid email', { fullName: 'T', email: 'not-an-email', password: TEST_PASSWORD }],
    ['an empty name', { fullName: '   ', email: TestApi.email(), password: TEST_PASSWORD }],
    ['an unknown field', { fullName: 'T', email: TestApi.email(), password: TEST_PASSWORD, role: 'ADMIN' }],
  ])('rejects %s with 422', async (_label, body) => {
    const res = await register(body).expect(422)
    expect(res.body.error.code).toBe('VALIDATION_ERROR')
    expect(Array.isArray(res.body.error.details)).toBe(true)
  })

  it('rejects a password equal to the email', async () => {
    const email = TestApi.email()
    const res = await register({ fullName: 'T', email, password: email }).expect(422)
    expect(res.body.error.details[0].path).toBe('password')
  })

  it('answers malformed JSON with 400 INVALID_JSON', async () => {
    const res = await api
      .request()
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":')
      .expect(400)
    expect(res.body.error.code).toBe('INVALID_JSON')
  })

  it('answers a body over 100kb with 413', async () => {
    const res = await api
      .request()
      .post('/api/v1/auth/login')
      .send({ email: 'a'.repeat(110_000), password: 'x' })
      .expect(413)
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE')
  })
})
