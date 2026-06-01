import { Controller, Get, HttpCode, HttpStatus, Res } from '@nestjs/common';
import { Response } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import { HealthService } from './health.service';

@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @Public()
  liveness() {
    return this.healthService.liveness();
  }

  @Get('ready')
  @Public()
  async readiness(@Res() res: Response): Promise<void> {
    const result = await this.healthService.readiness();
    const allUp = Object.values(result).every((v) => v === 'up');
    res.status(allUp ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE).json(result);
  }
}
