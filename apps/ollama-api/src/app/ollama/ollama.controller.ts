import { Body, Controller, Post, Res } from '@nestjs/common';
import { Response } from 'express';
import { OllamaService } from './ollama.service';
import { ChatRequestDto } from './dto/chat-request.dto';

@Controller('ollama')
export class OllamaController {
  constructor(private readonly ollamaService: OllamaService) {}

  /**
   * Non-streaming chat — returns the full response once complete.
   * POST /api/ollama/chat
   */
  @Post('chat')
  async chat(
    @Body() dto: ChatRequestDto,
  ): Promise<{ role: string; content: string }> {
    return this.ollamaService.chat(dto.messages, dto.model);
  }

  /**
   * Streaming chat via Server-Sent Events.
   * POST /api/ollama/chat/stream
   * Clients should use fetch() with ReadableStream to consume this endpoint.
   */
  @Post('chat/stream')
  chatStream(@Body() dto: ChatRequestDto, @Res() res: Response): void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    this.ollamaService.streamChat(dto.messages, dto.model).subscribe({
      next: (chunk) => res.write(`data: ${JSON.stringify(chunk)}\n\n`),
      error: (err: Error) => {
        res.write(
          `data: ${JSON.stringify({ error: err.message, done: true })}\n\n`,
        );
        res.end();
      },
      complete: () => res.end(),
    });
  }
}
