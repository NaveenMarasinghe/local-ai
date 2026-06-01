import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { AppModule } from './app/app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.use(helmet());
  app.use(helmet.hsts({ maxAge: 31536000 }));

  const allowedOrigins = process.env['ALLOWED_ORIGINS']
    ? process.env['ALLOWED_ORIGINS'].split(',').map((o) => o.trim())
    : ['http://localhost:3000', 'http://localhost:4200'];

  app.enableCors({ origin: allowedOrigins, credentials: true });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.setGlobalPrefix('api');

  const port = process.env['PORT'] ?? 3002;

  process.on('SIGTERM', async () => {
    Logger.log('SIGTERM received — closing rag-api gracefully', 'Bootstrap');
    await app.close();
    process.exit(0);
  });

  await app.listen(port);
  Logger.log(`🚀 rag-api running on: http://localhost:${port}/api`, 'Bootstrap');
}

bootstrap();
