import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import type { AppConfig } from '../../utilities/config.js'

export interface PaystackTransaction {
  status: string
  reference: string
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
  phone: string
}

export interface MpesaChargeResult {
  status: string
  displayText?: string
  message?: string
}

export interface PaystackGateway {
  initializeCard(input: CardCheckoutInput): Promise<{ authorizationUrl: string }>
  chargeMpesa(input: MpesaChargeInput): Promise<MpesaChargeResult>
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
