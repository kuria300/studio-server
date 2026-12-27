import { Router } from 'express'
import type { Request, Response } from 'express'
import { inject, injectable } from 'tsyringe'
import type { PrismaClient } from '#prisma'
import { container, TOKENS } from '../../container.js'

@injectable()
export class HealthController {
  constructor(@inject(TOKENS.Prisma) private readonly prisma: PrismaClient) {}

  check = async (_req: Request, res: Response) => {
    await this.prisma.$queryRaw`SELECT 1`
    res.status(200).json({ status: 'ok' })
  }
}

export class HealthRoutes {
  build() {
    const controller = container.resolve<HealthController>(TOKENS.HealthController)
    const router = Router()
    router.get('/', controller.check)
    return router
  }
}
