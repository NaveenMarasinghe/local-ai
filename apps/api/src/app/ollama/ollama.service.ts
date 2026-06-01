import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { isAxiosError } from 'axios';
import { Observable } from 'rxjs';

export interface OllamaChatMessage {
  role: string;
  content: string;
}

@Injectable()
export class OllamaService {
  private readonly logger = new Logger(OllamaService.name);
  private readonly ollamaApiUrl: string;
  private readonly defaultModel: string;

  constructor(private readonly configService: ConfigService) {
    this.ollamaApiUrl =
      this.configService.get<string>('OLLAMA_API_URL') ??
      'http://localhost:3001';
    this.defaultModel =
      this.configService.get<string>('OLLAMA_MODEL') ?? 'llama3';
  }

  streamChat(
    messages: OllamaChatMessage[],
    model?: string,
  ): Observable<string> {
    return new Observable<string>((subscriber) => {
      axios
        .post(
          `${this.ollamaApiUrl}/api/ollama/chat/stream`,
          { model: model ?? this.defaultModel, messages },
          { responseType: 'stream' },
        )
        .then((response) => {
          let buffer = '';

          response.data.on('data', (chunk: Buffer) => {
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
                  subscriber.error(new Error(parsed.error));
                  return;
                }
                if (parsed.content) {
                  subscriber.next(parsed.content);
                }
                if (parsed.done) {
                  subscriber.complete();
                }
              } catch {
                this.logger.warn('Failed to parse Ollama chunk');
              }
            }
          });

          response.data.on('end', () => subscriber.complete());
          response.data.on('error', (err: Error) => subscriber.error(err));
        })
        .catch((err: unknown) => {
          this.logger.error('Ollama service unavailable', err);
          if (isAxiosError(err)) {
            subscriber.error(
              new ServiceUnavailableException('Ollama service unavailable'),
            );
          } else {
            subscriber.error(err);
          }
        });
    });
  }
}
