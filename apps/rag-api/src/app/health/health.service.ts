import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection } from '@nestjs/mongoose';
import axios from 'axios';
import { Connection } from 'mongoose';

export interface ReadinessResult {
  mongodb: 'up' | 'down';
  api: 'up' | 'down';
  ollamaApi: 'up' | 'down';
}

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly configService: ConfigService,
  ) {}

  liveness(): { status: string; uptime: number; version: string } {
    return {
      status: 'ok',
      uptime: process.uptime(),
      version: process.env['npm_package_version'] ?? '1.0.0',
    };
  }

  async readiness(): Promise<ReadinessResult> {
    const [mongodbUp, apiUp, ollamaApiUp] = await Promise.all([
      this.checkMongoDB(),
      this.checkApi(),
      this.checkOllamaApi(),
    ]);

    return {
      mongodb: mongodbUp ? 'up' : 'down',
      api: apiUp ? 'up' : 'down',
      ollamaApi: ollamaApiUp ? 'up' : 'down',
    };
  }

  private async checkMongoDB(): Promise<boolean> {
    try {
      await this.connection.db?.admin().ping();
      return true;
    } catch (err) {
      this.logger.warn(`MongoDB health check failed: ${String(err)}`);
      return false;
    }
  }

  private async checkApi(): Promise<boolean> {
    try {
      const apiBase =
        this.configService.get<string>('API_BASE_URL') ?? 'http://localhost:3000';
      await axios.get(`${apiBase}/api/health`, { timeout: 3000 });
      return true;
    } catch {
      return false;
    }
  }

  private async checkOllamaApi(): Promise<boolean> {
    try {
      const ollamaUrl =
        this.configService.get<string>('OLLAMA_API_URL') ?? 'http://localhost:3001';
      await axios.get(`${ollamaUrl}/api/health`, { timeout: 3000 });
      return true;
    } catch {
      return false;
    }
  }
}
