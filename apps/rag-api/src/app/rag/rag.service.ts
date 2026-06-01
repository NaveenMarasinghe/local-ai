import { createHash, randomUUID } from 'crypto';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { Observable } from 'rxjs';
import { TemplatesService } from '../templates/templates.service';
import { ContextBuilderService } from './services/context-builder.service';
import { DataSourceFetcherService } from './services/data-source-fetcher.service';
import { OllamaForwarderService } from './services/ollama-forwarder.service';
import { RagStreamDto } from './dto/rag-stream.dto';

interface ConversationMessage {
  role: string;
  content: string;
}

@Injectable()
export class RagService {
  private readonly logger = new Logger(RagService.name);
  private readonly apiBaseUrl: string;

  constructor(
    private readonly templatesService: TemplatesService,
    private readonly dataSourceFetcher: DataSourceFetcherService,
    private readonly contextBuilder: ContextBuilderService,
    private readonly ollamaForwarder: OllamaForwarderService,
    private readonly configService: ConfigService,
  ) {
    this.apiBaseUrl =
      this.configService.get<string>('API_BASE_URL') ?? 'http://localhost:3000';
  }

  stream(
    dto: RagStreamDto,
    userId: string,
    roles: string[],
    jwt: string,
  ): Observable<{ event: string; data: string }> {
    const requestId = randomUUID();
    const userIdHash = createHash('sha256').update(userId).digest('hex');
    const startMs = Date.now();

    return new Observable((subscriber) => {
      this.execute(dto, roles, jwt, requestId, userIdHash, startMs)
        .then((stream$) => {
          stream$.subscribe({
            next: (event) => subscriber.next(event),
            error: (err: unknown) => {
              this.logger.error('RAG stream error', String(err));
              subscriber.next({
                event: 'error',
                data: JSON.stringify({ error: String(err) }),
              });
              subscriber.complete();
            },
            complete: () => subscriber.complete(),
          });
        })
        .catch((err: unknown) => {
          const status =
            err instanceof NotFoundException ? 404 : 500;
          this.logger.error(`RAG orchestration error [${status}]`, String(err));
          subscriber.next({
            event: 'error',
            data: JSON.stringify({ error: String(err) }),
          });
          subscriber.complete();
        });
    });
  }

  private async execute(
    dto: RagStreamDto,
    roles: string[],
    jwt: string,
    requestId: string,
    userIdHash: string,
    startMs: number,
  ): Promise<Observable<{ event: string; data: string }>> {
    // FR-03: Retrieve template (throws 404 if not found / inactive / role mismatch)
    const template = await this.templatesService.findById(dto.templateId, roles);

    // FR-04: Fetch all data sources in parallel
    const fetchedSources = await this.dataSourceFetcher.fetchAll(
      template.dataSources,
      jwt,
    );
    const dataSourceFailures = fetchedSources.filter((s) => s.items.length === 0).length;

    // Retrieve conversation history from api
    const history = await this.fetchConversationHistory(dto.conversationId, jwt);

    // FR-05: Build context
    const messages = this.contextBuilder.build(
      template.systemPrompt,
      fetchedSources,
      history,
      dto.message,
    );

    const estimatedTokens = this.contextBuilder.estimateTokens(messages);
    const model = template.model ?? undefined;

    this.logger.log(
      JSON.stringify({
        requestId,
        userIdHash,
        templateId: dto.templateId,
        role: dto.role ?? 'unspecified',
        model: model ?? this.configService.get('OLLAMA_MODEL') ?? 'llama3',
        dataSourceCount: template.dataSources.length,
        dataSourceFailures,
        estimatedTokens,
        durationMs: Date.now() - startMs,
      }),
    );

    // FR-06: Forward to ollama-api and wrap done event with metadata
    const baseStream$ = this.ollamaForwarder.stream(messages, model);

    return new Observable<{ event: string; data: string }>((sub) => {
      baseStream$.subscribe({
        next: (evt) => {
          if (evt.event === 'done' || evt.event === 'error') {
            // Enrich the done event with requestId and templateId
            if (evt.event === 'done') {
              sub.next({
                event: 'done',
                data: JSON.stringify({
                  conversationId: dto.conversationId,
                  templateId: dto.templateId,
                  model: model ?? this.configService.get('OLLAMA_MODEL') ?? 'llama3',
                  requestId,
                }),
              });
            } else {
              sub.next(evt);
            }
          } else {
            sub.next(evt);
          }
        },
        error: (err: unknown) => sub.error(err),
        complete: () => {
          sub.next({
            event: 'done',
            data: JSON.stringify({
              conversationId: dto.conversationId,
              templateId: dto.templateId,
              model: model ?? this.configService.get('OLLAMA_MODEL') ?? 'llama3',
              requestId,
            }),
          });
          sub.complete();
        },
      });
    });
  }

  private async fetchConversationHistory(
    conversationId: string,
    jwt: string,
  ): Promise<ConversationMessage[]> {
    try {
      const url = `${this.apiBaseUrl}/api/conversations/${conversationId}/messages`;
      const response = await axios.get<ConversationMessage[]>(url, {
        headers: { Authorization: `Bearer ${jwt}` },
      });
      return Array.isArray(response.data) ? response.data : [];
    } catch {
      this.logger.warn(`Could not fetch conversation history for ${conversationId}`);
      return [];
    }
  }
}
