import 'reflect-metadata'
import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { DeliveryPricing } from '../src/features/checkout/delivery.pricing.js'
import { kenyanPhoneSchema } from '../src/features/checkout/checkout.schemas.js'
import { PaystackSignature } from '../src/features/payments/paystack.signature.js'
import { AppConfig } from '../src/utilities/config.js'

const baseEnv = {
  NODE_ENV: 'test',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  CORS_ORIGIN: 'http://localhost:3001',
}

describe('delivery pricing', () => {
  const pricing = new DeliveryPricing(new AppConfig({ ...baseEnv, STANDARD_DELIVERY_FEE: '450' }))

  it('charges the standard fee below the threshold and nothing from it', () => {
    expect(pricing.fee('STANDARD', 7_499)).toBe(450)
    expect(pricing.fee('STANDARD', 7_500)).toBe(0)
    expect(pricing.fee('NEXT_DAY', 50_000)).toBe(2000)
  })

  it('refuses standard delivery under the threshold while the owner has not set the fee', () => {
    const unset = new DeliveryPricing(new AppConfig({ ...baseEnv, STANDARD_DELIVERY_FEE: '' }))
    expect(() => unset.fee('STANDARD', 5000)).toThrow(/not available yet/)
    expect(unset.fee('STANDARD', 25_000)).toBe(0)
    expect(unset.describe().options[0].fee).toBeNull()
  })
})

describe('Kenyan phone numbers', () => {
  it.each([
    ['0712 345 678', '+254712345678'],
    ['0112345678', '+254112345678'],
    ['254712345678', '+254712345678'],
    ['+254 712-345-678', '+254712345678'],
  ])('normalises %s', (input, expected) => {
    expect(kenyanPhoneSchema.parse(input)).toBe(expected)
  })

  it.each(['0812345678', '071234567', '+255712345678', 'call me'])('rejects %s', (input) => {
    expect(kenyanPhoneSchema.safeParse(input).success).toBe(false)
  })
})

describe('Paystack signatures', () => {
  const secret = 'whsec_unit_test'
  const secretKey = 'sk_test_unit'
  const verifier = new PaystackSignature(
    new AppConfig({ ...baseEnv, PAYSTACK_SECRET_KEY: secretKey, PAYSTACK_WEBHOOK_SECRET: secret }),
  )
  const body = Buffer.from('{"event":"charge.success","data":{"reference":"r1"}}')
  const now = 1_760_270_400
  const sign = (key: string, t: number) => createHmac('sha512', key).update(`${t}.`).update(body).digest('hex')

  it('accepts a current signature and either v1 during a secret rotation', () => {
    expect(verifier.isValid(body, { 'paystack-signature': `t=${now},v1=whk_a:${sign(secret, now)}` }, now)).toBe(true)
    const rotated = `t=${now},v1=whk_old:${sign('whsec_old', now)},v1=whk_new:${sign(secret, now)}`
    expect(verifier.isValid(body, { 'paystack-signature': rotated }, now)).toBe(true)
  })

  it('rejects a wrong secret, a changed body and a timestamp more than 5 minutes off', () => {
    expect(verifier.isValid(body, { 'paystack-signature': `t=${now},v1=whk_a:${sign('whsec_other', now)}` }, now)).toBe(false)
    const other = Buffer.from(body.toString().replace('r1', 'r2'))
    expect(verifier.isValid(other, { 'paystack-signature': `t=${now},v1=whk_a:${sign(secret, now)}` }, now)).toBe(false)
    expect(verifier.isValid(body, { 'paystack-signature': `t=${now},v1=whk_a:${sign(secret, now)}` }, now + 301)).toBe(false)
  })

  it('falls back to the legacy x-paystack-signature header keyed with the secret key', () => {
    const legacy = createHmac('sha512', secretKey).update(body).digest('hex')
    expect(verifier.isValid(body, { 'x-paystack-signature': legacy }, now)).toBe(true)
    expect(verifier.isValid(body, { 'x-paystack-signature': legacy.slice(0, -1) + (legacy.endsWith('0') ? '1' : '0') }, now)).toBe(false)
  })
})
