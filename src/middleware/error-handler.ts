import type { ErrorRequestHandler, NextFunction, Request, Response } from 'express'
import { injectable } from 'tsyringe'
import { ZodError } from 'zod'
import { Prisma } from '#prisma'
import { AppError } from '../utilities/app-error.js'

interface ErrorBody {
  error: { code: string; message: string; details?: unknown }
}

interface HttpLikeError {
  status: number
  expose: boolean
  type?: string
  message: string
}

@injectable()
export class ErrorMiddleware {
  readonly handle: ErrorRequestHandler = (err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err)
      return
    }
    const { status, body } = this.toResponse(err, req)
    res.status(status).json(body)
  }

  private toResponse(err: unknown, req: Request): { status: number; body: ErrorBody } {
    if (err instanceof AppError) {
      return this.build(err.status, err.code, err.message, err.details)
    }

    if (err instanceof ZodError) {
      const details = err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }))
      return this.build(422, 'VALIDATION_ERROR', 'The request is invalid', details)
    }

    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === 'P2002') {
        return this.build(409, 'CONFLICT', 'A record with these unique values already exists', err.meta)
      }
      if (err.code === 'P2025') {
        return this.build(404, 'NOT_FOUND', 'The requested record was not found')
      }
      if (err.code === 'P2003') {
        return this.build(409, 'CONFLICT', 'This record is still referenced by other records')
      }
    }

    // Errors raised by body-parser (bad JSON, payload too large) carry a public status.
    if (this.isHttpLikeError(err)) {
      const code =
        err.type === 'entity.parse.failed'
          ? 'INVALID_JSON'
          : err.type === 'entity.too.large'
            ? 'PAYLOAD_TOO_LARGE'
            : 'BAD_REQUEST'
      return this.build(err.status, code, err.message)
    }

    console.error(`[${req.method} ${req.originalUrl}] unhandled error`, err)
    return this.build(500, 'INTERNAL_ERROR', 'Something went wrong')
  }

  private isHttpLikeError(err: unknown): err is HttpLikeError {
    if (typeof err !== 'object' || err === null) return false
    const candidate = err as Partial<HttpLikeError>
    return (
      typeof candidate.status === 'number' &&
      candidate.status >= 400 &&
      candidate.status < 500 &&
      candidate.expose === true
    )
  }

  private build(status: number, code: string, message: string, details?: unknown) {
    const body: ErrorBody = { error: { code, message } }
    if (details !== undefined) body.error.details = details
    return { status, body }
  }
}
