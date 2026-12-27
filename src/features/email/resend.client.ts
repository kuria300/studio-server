import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import type { AppConfig } from '../../utilities/config.js'

export interface EmailMessage {
  to: string
  subject: string
  html: string
  text: string
  idempotencyKey: string
}

export type SendResult = 'sent' | 'skipped'

export interface EmailSender {
  send(message: EmailMessage): Promise<SendResult>
}

const RESEND_URL = 'https://api.resend.com/emails'
const TIMEOUT_MS = 10_000

export class EmailSendError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'EmailSendError'
  }
}

@injectable()
export class ResendClient implements EmailSender {
  private warned = false

  constructor(@inject(TOKENS.Config) private readonly config: AppConfig) {}

  async send(message: EmailMessage): Promise<SendResult> {
    if (!this.config.resendApiKey || !this.config.emailFrom) {
      if (!this.warned) {
        console.warn('[email] RESEND_API_KEY or EMAIL_FROM is not set: emails are skipped and retried later')
        this.warned = true
      }
      return 'skipped'
    }

    const response = await fetch(RESEND_URL, {
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${this.config.resendApiKey}`,
        'Content-Type': 'application/json',
        'User-Agent': 'studio-api/1.0',
        'Idempotency-Key': message.idempotencyKey.slice(0, 256),
      },
      body: JSON.stringify({
        from: this.config.emailFrom,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
    })

    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 300)
      throw new EmailSendError(response.status, `Resend answered ${response.status}: ${detail}`)
    }
    return 'sent'
  }
}
