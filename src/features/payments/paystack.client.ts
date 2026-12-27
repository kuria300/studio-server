import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import type { AppConfig } from '../../utilities/config.js'

// The subset of Paystack's transaction object this API reads.
export interface PaystackTransaction {
  // success | failed | abandoned | ongoing | pending | processing | queued | reversed
  status: string
  reference: string
  // Subunits: KES cents.
  amount: number
  currency: string
  channel?: string
  gateway_response?: string
  paid_at?: string | null
}

export interface CardCheckoutInput {
  email: string
  amountCents: number
  reference: string
  callbackUrl: string
  orderNumber: string
}

export interface MpesaChargeInput {
  email: string
  amountCents: number
  reference: string
  // E.164, e.g. +254712345678.
  phone: string
}

export interface MpesaChargeResult {
  // pay_offline (prompt sent to the phone) | pending | success | failed
  status: string
  displayText?: string
  message?: string
}

// The seam tests replace with a fake, so CI never calls Paystack.
export interface PaystackGateway {
  initializeCard(input: CardCheckoutInput): Promise<{ authorizationUrl: string }>
  chargeMpesa(input: MpesaChargeInput): Promise<MpesaChargeResult>
  // null when Paystack has no transaction with this reference (the customer never reached it).
  verify(reference: string): Promise<PaystackTransaction | null>
}

export class PaystackError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'PaystackError'
  }

  // Paystack refused the request itself (bad phone, channel not enabled) rather than failing.
  get isRejection() {
    return this.status >= 400 && this.status < 500
  }
}

interface Envelope<T> {
  status: boolean
  message: string
  data?: T
}

const BASE_URL = 'https://api.paystack.co'
const TIMEOUT_MS = 10_000

// Paystack REST API: https://paystack.com/docs/api/transaction/ and /docs/api/charge/
@injectable()
export class PaystackClient implements PaystackGateway {
  constructor(@inject(TOKENS.Config) private readonly config: AppConfig) {}

  async initializeCard(input: CardCheckoutInput) {
    const data = await this.request<{ authorization_url: string }>('POST', '/transaction/initialize', {
      email: input.email,
      amount: input.amountCents,
      currency: 'KES',
      reference: input.reference,
      callback_url: input.callbackUrl,
      // Card only: M-Pesa goes through the charge API so the STK prompt starts from our page.
      channels: ['card'],
      metadata: JSON.stringify({ order_number: input.orderNumber }),
    })
    if (!data?.authorization_url) throw new PaystackError(502, 'Paystack did not return a checkout URL')
    return { authorizationUrl: data.authorization_url }
  }

  async chargeMpesa(input: MpesaChargeInput) {
    const data = await this.request<{ status: string; display_text?: string; message?: string }>('POST', '/charge', {
      email: input.email,
      amount: input.amountCents,
      currency: 'KES',
      reference: input.reference,
      mobile_money: { phone: input.phone, provider: 'mpesa' },
    })
    if (!data?.status) throw new PaystackError(502, 'Paystack did not return a charge status')
    return { status: data.status, displayText: data.display_text, message: data.message }
  }

  async verify(reference: string) {
    try {
      const data = await this.request<PaystackTransaction>(
        'GET',
        `/transaction/verify/${encodeURIComponent(reference)}`,
      )
      return data ?? null
    } catch (error) {
      // An order whose card page was never opened has no Paystack transaction yet.
      if (error instanceof PaystackError && (error.status === 404 || /not found/i.test(error.message))) {
        return null
      }
      throw error
    }
  }

  private async request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T | undefined> {
    if (!this.config.paystackSecretKey) throw new PaystackError(503, 'PAYSTACK_SECRET_KEY is not set')

    let response: Response
    try {
      response = await fetch(`${BASE_URL}${path}`, {
        method,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          Authorization: `Bearer ${this.config.paystackSecretKey}`,
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    } catch (error) {
      throw new PaystackError(503, `Could not reach Paystack: ${error instanceof Error ? error.message : 'network error'}`)
    }

    const envelope = (await response.json().catch(() => null)) as Envelope<T> | null
    if (!response.ok || !envelope?.status) {
      throw new PaystackError(response.ok ? 502 : response.status, envelope?.message ?? `Paystack answered ${response.status}`)
    }
    return envelope.data
  }
}
