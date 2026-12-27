import type { Request, Response } from 'express'
import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import type { PaymentService } from './payment.service.js'
import type { PaystackSignature } from './paystack.signature.js'

interface PaystackEvent {
  event?: unknown
  data?: { reference?: unknown }
}

// POST /api/v1/payments/paystack/webhook, mounted with express.raw() so the signature is checked
// over the exact bytes Paystack signed (re-serialised JSON would not match).
@injectable()
export class PaystackWebhookController {
  constructor(
    @inject(TOKENS.PaystackSignature) private readonly signature: PaystackSignature,
    @inject(TOKENS.PaymentService) private readonly payments: PaymentService,
  ) {}

  handle = async (req: Request, res: Response) => {
    const raw: unknown = req.body
    if (!Buffer.isBuffer(raw) || !this.signature.isValid(raw, req.headers)) {
      res.status(401).json({ error: { code: 'INVALID_SIGNATURE', message: 'Signature check failed' } })
      return
    }

    let event: PaystackEvent
    try {
      event = JSON.parse(raw.toString('utf8')) as PaystackEvent
    } catch {
      res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Body is not JSON' } })
      return
    }

    if (event.event === 'charge.success' && typeof event.data?.reference === 'string') {
      try {
        await this.payments.confirmByReference(event.data.reference)
      } catch (error) {
        // A non-2xx answer makes Paystack retry later (every few minutes, then hourly for 72 hours).
        console.error(`[payments] webhook for ${event.data.reference} failed; Paystack will retry`, error)
        res.status(500).json({ error: { code: 'RETRY_LATER', message: 'Could not process the event yet' } })
        return
      }
    }
    // Paystack expects 200 for every event, including the ones we do not act on.
    res.status(200).json({ received: true })
  }
}
