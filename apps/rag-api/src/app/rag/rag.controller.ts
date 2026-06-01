import { Body, Controller, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { RequestUser } from '../auth/strategies/jwt.strategy';
import { RagStreamDto } from './dto/rag-stream.dto';
import { RagService } from './rag.service';

interface RequestWithUser extends Request {
  user: RequestUser;
}

@Controller('rag')
@UseGuards(JwtAuthGuard, RolesGuard)
export class RagController {
  constructor(private readonly ragService: RagService) {}

  @Post('stream')
  stream(
    @Body() dto: RagStreamDto,
    @Req() req: RequestWithUser,
    @Res() res: Response,
  ): void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const authHeader = req.headers['authorization'] ?? '';
    const jwt = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';

    this.ragService
      .stream(dto, req.user.userId, req.user.roles, jwt)
      .subscribe({
        next: (evt) =>
          res.write(`event: ${evt.event}\ndata: ${evt.data}\n\n`),
        error: (err: unknown) => {
          res.write(
            `event: error\ndata: ${JSON.stringify({ error: String(err) })}\n\n`,
          );
          res.end();
        },
        complete: () => res.end(),
      });
  }
}
