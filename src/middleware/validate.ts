import type { NextFunction, Request, RequestHandler, Response } from 'express'
import type { z } from 'zod'

interface RequestSchemas {
  body?: z.ZodType
  query?: z.ZodType
  params?: z.ZodType
}

// Parses body/query/params up front. Express 5 makes req.query a read-only getter,
// so parsed values live on req.validated and are read back through the typed accessors.
export class Validate {
  constructor(private readonly schemas: RequestSchemas) {}

  readonly handle: RequestHandler = (req: Request, _res: Response, next: NextFunction) => {
    req.validated = {
      body: this.schemas.body?.parse(req.body ?? {}),
      query: this.schemas.query?.parse(req.query),
      params: this.schemas.params?.parse(req.params),
    }
    next()
  }

  static body<S extends z.ZodType>(req: Request, _schema: S): z.output<S> {
    return req.validated?.body as z.output<S>
  }

  static query<S extends z.ZodType>(req: Request, _schema: S): z.output<S> {
    return req.validated?.query as z.output<S>
  }

  static params<S extends z.ZodType>(req: Request, _schema: S): z.output<S> {
    return req.validated?.params as z.output<S>
  }
}
