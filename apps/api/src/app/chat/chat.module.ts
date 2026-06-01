import {
  MiddlewareConsumer,
  Module,
  NestModule,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import {
  Conversation,
  ConversationSchema,
} from '../database/schemas/conversation.schema';
import {
  DataRecord,
  DataRecordSchema,
} from '../database/schemas/data-record.schema';
import {
  Message,
  MessageSchema,
} from '../database/schemas/message.schema';
import { OllamaModule } from '../ollama/ollama.module';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { PromptSanitizationMiddleware } from './middleware/prompt-sanitization.middleware';

@Module({
  imports: [
    ConfigModule,
    MongooseModule.forFeature([
      { name: Conversation.name, schema: ConversationSchema },
      { name: Message.name, schema: MessageSchema },
      { name: DataRecord.name, schema: DataRecordSchema },
    ]),
    OllamaModule,
  ],
  controllers: [ChatController],
  providers: [ChatService],
})
export class ChatModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(PromptSanitizationMiddleware).forRoutes('chat');
  }
}
