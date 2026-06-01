import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TemplatesModule } from '../templates/templates.module';
import { ApiKeyAuthMiddleware } from './middleware/api-key-auth.middleware';
import { PromptSanitizationMiddleware } from './middleware/prompt-sanitization.middleware';
import { ContextBuilderService } from './services/context-builder.service';
import { DataSourceFetcherService } from './services/data-source-fetcher.service';
import { OllamaForwarderService } from './services/ollama-forwarder.service';
import { RagController } from './rag.controller';
import { RagService } from './rag.service';

@Module({
  imports: [AuthModule, TemplatesModule],
  controllers: [RagController],
  providers: [
    RagService,
    DataSourceFetcherService,
    ContextBuilderService,
    OllamaForwarderService,
  ],
})
export class RagModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(ApiKeyAuthMiddleware, PromptSanitizationMiddleware)
      .forRoutes({ path: 'rag/stream', method: RequestMethod.POST });
  }
}
