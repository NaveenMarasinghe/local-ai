import {
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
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

  constructor(
    @InjectModel(Conversation.name)
    private readonly conversationModel: Model<ConversationDocument>,
    @InjectModel(Message.name)
    private readonly messageModel: Model<MessageDocument>,
    @InjectModel(DataRecord.name)
    private readonly dataRecordModel: Model<DataRecordDocument>,
    private readonly ollamaService: OllamaService,
  ) {}

  streamChat(
    dto: SendMessageDto,
    userId: string,
  ): Observable<{ event: string; data: string }> {
    return new Observable((subscriber) => {
      this.buildContextAndStream(dto, userId, subscriber).catch((err: unknown) => {
        this.logger.error('Chat stream error', err);
        subscriber.error(err);
      });
    });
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
