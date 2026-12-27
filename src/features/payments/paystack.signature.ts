import { createHmac, timingSafeEqual } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'
import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import type { AppConfig } from '../../utilities/config.js'

const MAX_CLOCK_SKEW_SECONDS = 300

@injectable()
export class PaystackSignature {
  constructor(@inject(TOKENS.Config) private readonly config: AppConfig) {}

  isValid(rawBody: Buffer, headers: IncomingHttpHeaders, nowSeconds = Math.floor(Date.now() / 1000)) {
    const current = PaystackSignature.single(headers['paystack-signature'])
    if (current && this.config.paystackWebhookSecret) {
      return this.isValidCurrent(rawBody, current, this.config.paystackWebhookSecret, nowSeconds)
    }
    const legacy = PaystackSignature.single(headers['x-paystack-signature'])
    if (legacy && this.config.paystackSecretKey) {
      const expected = createHmac('sha512', this.config.paystackSecretKey).update(rawBody).digest('hex')
      return PaystackSignature.equalHex(legacy, expected)
    }
    return false
  }

  private isValidCurrent(rawBody: Buffer, header: string, secret: string, nowSeconds: number) {
    let timestamp: string | undefined
    const signatures: string[] = []
    for (const part of header.split(',')) {
      const separator = part.indexOf('=')
      if (separator === -1) continue
      const key = part.slice(0, separator).trim()
      const value = part.slice(separator + 1).trim()
      if (key === 't') timestamp = value
      if (key === 'v1') signatures.push(value.includes(':') ? value.slice(value.indexOf(':') + 1) : value)
    }
    if (!timestamp || !/^\d+$/.test(timestamp) || signatures.length === 0) return false
    if (Math.abs(nowSeconds - Number(timestamp)) > MAX_CLOCK_SKEW_SECONDS) return false

    const expected = createHmac('sha512', secret).update(`${timestamp}.`).update(rawBody).digest('hex')
    return signatures.some((signature) => PaystackSignature.equalHex(signature, expected))
  }

  private static equalHex(received: string, expected: string) {
    const a = Buffer.from(received.toLowerCase(), 'utf8')
    const b = Buffer.from(expected, 'utf8')
    return a.length === b.length && timingSafeEqual(a, b)
  }

  private static single(value: string | string[] | undefined) {
    return Array.isArray(value) ? value[0] : value
  }
}
