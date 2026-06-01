import {
  Injectable,
  Logger,
  NestMiddleware,
} from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(previous|all|above|prior)\s+instructions?/i,
  /system\s*prompt/i,
  /\bjailbreak\b/i,
  /\bact\s+as\b/i,
  /you\s+are\s+now\b/i,
  /\bdisregard\b/i,
  /\boverride\b/i,
  /<\|.*?\|>/i,
  /\[INST\]|\[\/INST\]/i,
  /<<SYS>>|<\/SYS>/i,
];

@Injectable()
export class PromptSanitizationMiddleware implements NestMiddleware {
  private readonly logger = new Logger(PromptSanitizationMiddleware.name);

  use(req: Request, res: Response, next: NextFunction): void {
    const body = req.body as Record<string, unknown>;
    const message = typeof body?.['message'] === 'string' ? body['message'] : '';

    for (const pattern of INJECTION_PATTERNS) {
      if (pattern.test(message)) {
        this.logger.warn('Prompt injection attempt detected', 'PromptSanitization');
        res.status(400).json({ error: 'PROMPT_INJECTION_DETECTED' });
        return;
      }
    }

    next();
  }
}
