import { Body, Controller, Logger, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { RequestUser } from '../auth/strategies/jwt.strategy';
import { ChatService } from './chat.service';
import { SendMessageDto } from './dto/send-message.dto';

interface RequestWithUser extends Request {
  user: RequestUser;
}

@Controller('chat')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ChatController {
  private readonly logger = new Logger(ChatController.name);

  constructor(private readonly chatService: ChatService) {}

  @Post('stream')
  streamChat(
    @Body() dto: SendMessageDto,
    @Req() req: RequestWithUser,
    @Res() res: Response,
  ): void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const userId = req.user.userId;
    const authHeader = req.headers['authorization'] ?? '';
    const jwt = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';

    this.chatService.streamChat(dto, userId, jwt).subscribe({
      next: (item) => {
        res.write(`event: ${item.event}\ndata: ${item.data}\n\n`);
      },
      error: (err: Error) => {
        this.logger.error('Stream error', err.message);
        res.write(`event: error\ndata: ${JSON.stringify({ error: err.message })}\n\n`);
        res.end();
      },
      complete: () => {
        res.end();
      },
    });
  }
}
