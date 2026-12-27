export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
    this.name = 'AppError'
  }

  static badRequest(code: string, message: string, details?: unknown) {
    return new AppError(400, code, message, details)
  }

  static unauthorized(code: string, message: string) {
    return new AppError(401, code, message)
  }

  static forbidden(message = 'You do not have permission to do this') {
    return new AppError(403, 'FORBIDDEN', message)
  }

  static notFound(code: string, message: string) {
    return new AppError(404, code, message)
  }

  static conflict(code: string, message: string) {
    return new AppError(409, code, message)
  }

  static unprocessable(code: string, message: string) {
    return new AppError(422, code, message)
  }
}
