import { createHash } from 'crypto';
import { randomUUID } from 'crypto';
import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';

const INJECTION_PATTERNS: Array<{ name: string; pattern: RegExp }> = [
  { name: 'ignore_instructions', pattern: /ignore\s+(previous|all|above|prior)\s+instructions?/i },
  { name: 'system_prompt', pattern: /system\s+prompt/i },
  { name: 'jailbreak', pattern: /\bjailbreak\b/i },
  { name: 'act_as', pattern: /\bact\s+as\b/i },
  { name: 'you_are_now', pattern: /you\s+are\s+now\b/i },
  { name: 'disregard', pattern: /\bdisregard\b/i },
  { name: 'override', pattern: /\boverride\b/i },
  { name: 'token_delimiter', pattern: /<\|.*?\|>/i },
  { name: 'llama_inst', pattern: /\[INST\]|\[\/INST\]/i },
  { name: 'llama_sys', pattern: /<<SYS>>|<\/SYS>/i },
];

@Injectable()
export class PromptSanitizationMiddleware implements NestMiddleware {
  private readonly logger = new Logger(PromptSanitizationMiddleware.name);

  use(req: Request, res: Response, next: NextFunction): void {
    const body = req.body as Record<string, unknown>;
    const message = typeof body?.['message'] === 'string' ? body['message'] : '';

    for (const { name, pattern } of INJECTION_PATTERNS) {
      if (pattern.test(message)) {
        const requestId = randomUUID();
        const userId = typeof body?.['userId'] === 'string' ? body['userId'] : 'unknown';
        const userIdHash = createHash('sha256').update(userId).digest('hex');

        this.logger.warn(
          JSON.stringify({
            event: 'PROMPT_INJECTION_DETECTED',
            requestId,
            userIdHash,
            pattern: name,
            timestamp: new Date().toISOString(),
          }),
          'PromptSanitization',
        );

        res.status(400).json({ error: 'PROMPT_INJECTION_DETECTED' });
        return;
      }
    }

    next();
  }
}
