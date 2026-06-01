import {
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import axios from 'axios';
import { Model, Types } from 'mongoose';
import { Observable } from 'rxjs';
import {
  Conversation,
  ConversationDocument,
} from '../database/schemas/conversation.schema';
import {
  DataRecord,
  DataRecordDocument,
} from '../database/schemas/data-record.schema';
import {
  Message,
  MessageDocument,
} from '../database/schemas/message.schema';
import { OllamaService } from '../ollama/ollama.service';
import { SendMessageDto } from './dto/send-message.dto';

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  private readonly ragApiUrl: string;
  private readonly internalApiKey: string;

  constructor(
    @InjectModel(Conversation.name)
    private readonly conversationModel: Model<ConversationDocument>,
    @InjectModel(Message.name)
    private readonly messageModel: Model<MessageDocument>,
    @InjectModel(DataRecord.name)
    private readonly dataRecordModel: Model<DataRecordDocument>,
    private readonly ollamaService: OllamaService,
    private readonly configService: ConfigService,
  ) {
    this.ragApiUrl =
      this.configService.get<string>('RAG_API_URL') ?? 'http://localhost:3002';
    this.internalApiKey =
      this.configService.get<string>('INTERNAL_API_KEY') ?? '';
  }

  streamChat(
    dto: SendMessageDto,
    userId: string,
    jwt: string,
  ): Observable<{ event: string; data: string }> {
    if (dto.templateId) {
      return this.forwardToRagApi(dto, userId, jwt);
    }
    return new Observable((subscriber) => {
      this.buildContextAndStream(dto, userId, subscriber).catch((err: unknown) => {
        this.logger.error('Chat stream error', err);
        subscriber.error(err);
      });
    });
  }

  private forwardToRagApi(
    dto: SendMessageDto,
    userId: string,
    jwt: string,
  ): Observable<{ event: string; data: string }> {
    return new Observable((subscriber) => {
      this.prepareAndForward(dto, userId, jwt, subscriber).catch((err: unknown) => {
        this.logger.error('RAG prepare error', err);
        subscriber.next({ event: 'error', data: JSON.stringify({ error: String(err) }) });
        subscriber.complete();
      });
    });
  }

  private async prepareAndForward(
    dto: SendMessageDto,
    userId: string,
    jwt: string,
    subscriber: { next: (v: { event: string; data: string }) => void; complete: () => void },
  ): Promise<void> {
    // RBAC: verify conversation belongs to this user
    const conversation = await this.conversationModel.findOne({
      _id: new Types.ObjectId(dto.conversationId),
      userId: new Types.ObjectId(userId),
    });
    if (!conversation) {
      subscriber.next({ event: 'error', data: JSON.stringify({ error: 'Conversation not found' }) });
      subscriber.complete();
      return;
    }

    // Save user message
    await this.messageModel.create({
      conversationId: new Types.ObjectId(dto.conversationId),
      role: 'user',
      content: dto.message,
    });

    let assistantContent = '';

    const response = await axios.post(
      `${this.ragApiUrl}/api/rag/stream`,
      { conversationId: dto.conversationId, message: dto.message, templateId: dto.templateId },
      {
        responseType: 'stream',
        headers: {
          'x-internal-api-key': this.internalApiKey,
          Authorization: `Bearer ${jwt}`,
          'Content-Type': 'application/json',
        },
      },
    );

    await new Promise<void>((resolve, reject) => {
      let buffer = '';

      response.data.on('data', (chunk: Buffer) => {
        buffer += chunk.toString();
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        let currentEvent = 'delta';
        for (const line of lines) {
          if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            const jsonStr = line.slice(5).trim();
            if (jsonStr) {
              subscriber.next({ event: currentEvent, data: jsonStr });
              if (currentEvent === 'delta') {
                try {
                  const parsed = JSON.parse(jsonStr) as { token?: string };
                  if (parsed.token) assistantContent += parsed.token;
                } catch { /* skip */ }
              }
              currentEvent = 'delta';
            }
          }
        }
      });

      response.data.on('end', () => resolve());
      response.data.on('error', (err: Error) => {
        this.logger.error('rag-api stream error', err.message);
        subscriber.next({ event: 'error', data: JSON.stringify({ error: err.message }) });
        resolve();
      });
    });

    // Save assistant reply (only if we got content)
    if (assistantContent) {
      await this.messageModel.create({
        conversationId: new Types.ObjectId(dto.conversationId),
        role: 'assistant',
        content: assistantContent,
      });
    }

    subscriber.complete();
  }

  private async buildContextAndStream(
    dto: SendMessageDto,
    userId: string,
    subscriber: {
      next: (v: { event: string; data: string }) => void;
      error: (e: unknown) => void;
      complete: () => void;
    },
  ): Promise<void> {
    const conversation = await this.conversationModel.findOne({
      _id: new Types.ObjectId(dto.conversationId),
      userId: new Types.ObjectId(userId),
    });

    if (!conversation) {
      throw new ForbiddenException('Conversation not found or access denied');
    }

    const [priorMessages, dataRecords] = await Promise.all([
      this.messageModel
        .find({ conversationId: new Types.ObjectId(dto.conversationId) })
        .sort({ createdAt: 1 })
        .limit(10),
      this.dataRecordModel
        .find({ userId: new Types.ObjectId(userId) })
        .sort({ createdAt: -1 })
        .limit(5),
    ]);

    const contextText = dataRecords.length
      ? dataRecords.map((r) => `${r.title}: ${r.body}`).join('\n')
      : 'No additional context available.';

    const ollamaMessages = [
      {
        role: 'system',
        content: `You are a helpful assistant. Use the following user data as context:\n${contextText}`,
      },
      ...priorMessages.map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: dto.message },
    ];

    await this.messageModel.create({
      conversationId: new Types.ObjectId(dto.conversationId),
      role: 'user',
      content: dto.message,
    });

    let assistantContent = '';

    this.ollamaService.streamChat(ollamaMessages).subscribe({
      next: (token: string) => {
        assistantContent += token;
        subscriber.next({
          event: 'delta',
          data: JSON.stringify({ token }),
        });
      },
      error: (err: unknown) => {
        subscriber.error(err);
      },
      complete: async () => {
        const savedMessage = await this.messageModel.create({
          conversationId: new Types.ObjectId(dto.conversationId),
          role: 'assistant',
          content: assistantContent,
        });

        subscriber.next({
          event: 'done',
          data: JSON.stringify({
            conversationId: dto.conversationId,
            messageId: (savedMessage._id as { toString(): string }).toString(),
          }),
        });
        subscriber.complete();
      },
    });
  }
}
