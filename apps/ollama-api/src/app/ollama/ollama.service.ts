import { Injectable, Logger } from '@nestjs/common';
import axios, { isAxiosError } from 'axios';
import { Observable } from 'rxjs';
import { ChatMessageDto } from './dto/chat-message.dto';

@Injectable()
export class OllamaService {
  private readonly logger = new Logger(OllamaService.name);
  private readonly baseUrl =
    process.env['OLLAMA_BASE_URL'] ?? 'http://localhost:11434';
  private readonly defaultModel = process.env['OLLAMA_MODEL'] ?? 'llama3';

  async chat(
    messages: ChatMessageDto[],
    model?: string,
  ): Promise<{ role: string; content: string }> {
    try {
      const response = await axios.post(`${this.baseUrl}/api/chat`, {
        model: model ?? this.defaultModel,
        messages,
        stream: false,
      });
      return response.data.message as { role: string; content: string };
    } catch (err) {
      if (isAxiosError(err) && err.response) {
        throw new Error(
          `Ollama ${err.response.status}: ${JSON.stringify(err.response.data)}`,
        );
      }
      throw err;
    }
  }

  streamChat(
    messages: ChatMessageDto[],
    model?: string,
  ): Observable<{ content: string; done: boolean }> {
    return new Observable((subscriber) => {
      axios
        .post(
          `${this.baseUrl}/api/chat`,
          { model: model ?? this.defaultModel, messages, stream: true },
          { responseType: 'stream' },
        )
        .then((response) => {
          let buffer = '';

          response.data.on('data', (chunk: Buffer) => {
            buffer += chunk.toString();
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';

            for (const line of lines) {
              if (!line.trim()) continue;
              try {
                const parsed = JSON.parse(line) as {
                  message?: { content: string };
                  done: boolean;
                };
                subscriber.next({
                  content: parsed.message?.content ?? '',
                  done: parsed.done,
                });
                if (parsed.done) subscriber.complete();
              } catch {
                this.logger.warn('Failed to parse Ollama chunk');
              }
            }
          });

          response.data.on('end', () => subscriber.complete());
          response.data.on('error', (err: Error) => subscriber.error(err));
        })
        .catch((err: unknown) => {
          if (isAxiosError(err) && err.response) {
            subscriber.error(
              new Error(
                `Ollama ${err.response.status}: ${JSON.stringify(err.response.data)}`,
              ),
            );
          } else {
            subscriber.error(err);
          }
        });
    });
  }
}
