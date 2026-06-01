import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { NextFunction, Request, Response } from 'express';

@Injectable()
export class ApiKeyAuthMiddleware implements NestMiddleware {
  private readonly logger = new Logger(ApiKeyAuthMiddleware.name);

  use(req: Request, res: Response, next: NextFunction): void {
    const provided = req.headers['x-internal-api-key'];
    const expected = process.env['INTERNAL_API_KEY'];

    if (!expected) {
      this.logger.error('INTERNAL_API_KEY env var is not set');
      res.status(500).json({ error: 'SERVER_MISCONFIGURATION' });
      return;
    }

    if (
      typeof provided !== 'string' ||
      provided.length !== expected.length ||
      !timingSafeEqual(Buffer.from(provided), Buffer.from(expected))
    ) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }

    next();
  }
}
