import { Module } from '@nestjs/common';
import { OllamaModule } from './ollama/ollama.module';

@Module({
  imports: [OllamaModule],
})
export class AppModule {}
