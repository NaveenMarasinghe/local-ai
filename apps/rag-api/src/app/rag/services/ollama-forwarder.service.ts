import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { isAxiosError } from 'axios';
import { Observable } from 'rxjs';
import { OllamaMessage } from './context-builder.service';

// Simple hand-rolled circuit breaker
class CircuitBreaker {
  private consecutiveFailures = 0;
  private openedAt: number | null = null;
  private readonly threshold: number;
  private readonly halfOpenAfterMs: number;

  constructor(threshold = 5, halfOpenAfterMs = 30_000) {
    this.threshold = threshold;
    this.halfOpenAfterMs = halfOpenAfterMs;
  }

  get isOpen(): boolean {
    if (this.openedAt === null) return false;
    if (Date.now() - this.openedAt >= this.halfOpenAfterMs) {
      // Half-open: allow one probe
      this.openedAt = null;
      this.consecutiveFailures = 0;
      return false;
    }
    return true;
  }

  recordSuccess(): void {
    this.consecutiveFailures = 0;
    this.openedAt = null;
  }

  recordFailure(): void {
    this.consecutiveFailures++;
    if (this.consecutiveFailures >= this.threshold) {
      this.openedAt = Date.now();
    }
  }
}

@Injectable()
export class OllamaForwarderService {
  private readonly logger = new Logger(OllamaForwarderService.name);
  private readonly ollamaApiUrl: string;
  private readonly defaultModel: string;
  private readonly streamTimeoutMs: number;
  private readonly breaker = new CircuitBreaker(5, 30_000);

  constructor(private readonly configService: ConfigService) {
    this.ollamaApiUrl =
      this.configService.get<string>('OLLAMA_API_URL') ?? 'http://localhost:3001';
    this.defaultModel =
      this.configService.get<string>('OLLAMA_MODEL') ?? 'llama3';
    this.streamTimeoutMs = parseInt(
      this.configService.get<string>('OLLAMA_STREAM_TIMEOUT_MS') ?? '120000',
      10,
    );
  }

  stream(
    messages: OllamaMessage[],
    model?: string,
  ): Observable<{ event: string; data: string }> {
    return new Observable((subscriber) => {
      if (this.breaker.isOpen) {
        subscriber.next({
          event: 'error',
          data: JSON.stringify({ error: 'SERVICE_UNAVAILABLE' }),
        });
        subscriber.complete();
        return;
      }

      const resolvedModel = model ?? this.defaultModel;
      let timeoutHandle: ReturnType<typeof setTimeout> | null = null;

      const resetTimeout = () => {
        if (timeoutHandle) clearTimeout(timeoutHandle);
        timeoutHandle = setTimeout(() => {
          this.logger.warn('Ollama stream timed out');
          subscriber.next({
            event: 'error',
            data: JSON.stringify({ error: 'STREAM_TIMEOUT' }),
          });
          subscriber.complete();
        }, this.streamTimeoutMs);
      };

      resetTimeout();

      axios
        .post(
          `${this.ollamaApiUrl}/api/ollama/chat/stream`,
          { model: resolvedModel, messages },
          { responseType: 'stream' },
        )
        .then((response) => {
          let buffer = '';

          response.data.on('data', (chunk: Buffer) => {
            resetTimeout();
            buffer += chunk.toString();
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed || !trimmed.startsWith('data:')) continue;
              const jsonStr = trimmed.slice(5).trim();
              if (!jsonStr) continue;
              try {
                const parsed = JSON.parse(jsonStr) as {
                  content?: string;
                  done?: boolean;
                  error?: string;
                };

                if (parsed.error) {
                  this.breaker.recordFailure();
                  subscriber.next({
                    event: 'error',
                    data: JSON.stringify({ error: parsed.error }),
                  });
                  subscriber.complete();
                  return;
                }

                if (parsed.content) {
                  subscriber.next({
                    event: 'delta',
                    data: JSON.stringify({ token: parsed.content }),
                  });
                }

                if (parsed.done) {
                  this.breaker.recordSuccess();
                }
              } catch {
                this.logger.warn('Failed to parse Ollama chunk');
              }
            }
          });

          response.data.on('end', () => {
            if (timeoutHandle) clearTimeout(timeoutHandle);
            this.breaker.recordSuccess();
            subscriber.complete();
          });

          response.data.on('error', (err: Error) => {
            if (timeoutHandle) clearTimeout(timeoutHandle);
            this.breaker.recordFailure();
            this.logger.error('Ollama stream error', err.message);
            subscriber.next({
              event: 'error',
              data: JSON.stringify({ error: err.message }),
            });
            subscriber.complete();
          });
        })
        .catch((err: unknown) => {
          if (timeoutHandle) clearTimeout(timeoutHandle);
          this.breaker.recordFailure();
          const message = isAxiosError(err)
            ? `Ollama ${err.response?.status ?? 'unreachable'}`
            : String(err);
          this.logger.error('Ollama forwarder error', message);
          subscriber.next({
            event: 'error',
            data: JSON.stringify({ error: message }),
          });
          subscriber.complete();
        });
    });
  }
}
