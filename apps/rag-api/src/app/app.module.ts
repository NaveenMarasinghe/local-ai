import { Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { RolesGuard } from './auth/guards/roles.guard';
import { HealthModule } from './health/health.module';
import { RagModule } from './rag/rag.module';
import { TemplatesModule } from './templates/templates.module';

const LOCAL_MONGO_URI = 'mongodb://localhost:27017/rag-api';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([
      {
        name: 'global',
        ttl: parseInt(process.env['THROTTLE_TTL'] ?? '60', 10) * 1000,
        limit: parseInt(process.env['THROTTLE_LIMIT'] ?? '30', 10),
      },
    ]),
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => {
        const uri = configService.get<string>('MONGODB_URI');
        if (!uri || uri.includes('<user>')) {
          Logger.warn(
            `MONGODB_URI is not configured — falling back to local MongoDB: ${LOCAL_MONGO_URI}`,
            'AppModule',
          );
          return { uri: LOCAL_MONGO_URI };
        }
        return { uri };
      },
      inject: [ConfigService],
    }),
    AuthModule,
    HealthModule,
    TemplatesModule,
    RagModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
