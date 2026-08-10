import './observability/tracing/instrumentation';
import 'reflect-metadata';

import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import helmet from 'helmet';

import { ApiExceptionFilter } from './common/api-exception.filter';
import { SafeLogger } from './common/safe-logger';
import { environment } from './config/environment';
import { httpsRedirectMiddleware } from './security/https-redirect.middleware';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  app.useLogger(new SafeLogger('backend'));
  app.set('trust proxy', environment.trustProxyHops);
  app.use(httpsRedirectMiddleware);
  app.enableCors({
    credentials: true,
    origin: environment.corsOrigins,
  });
  app.use(
    helmet({
      strictTransportSecurity: environment.requireTls
        ? { includeSubDomains: true, maxAge: 31_536_000, preload: true }
        : false,
      contentSecurityPolicy: {
        directives: {
          connectSrc: ["'self'", ...environment.corsOrigins],
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
        },
      },
    }),
  );
  app.useBodyParser('json', {
    limit: environment.httpPayloadLimit,
    verify(request: Request, _response: Response, buffer: Buffer) {
      (request as typeof request & { rawBody?: Buffer }).rawBody =
        Buffer.from(buffer);
    },
  });
  app.useGlobalFilters(new ApiExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      forbidNonWhitelisted: true,
      transform: true,
      whitelist: true,
    }),
  );

  if (environment.swaggerEnabled) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Solis Plataformas API')
      .setDescription('API do monolito modular da plataforma de recarga.')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup(
      'docs',
      app,
      SwaggerModule.createDocument(app, swaggerConfig),
    );
  }

  app.enableShutdownHooks(['SIGINT', 'SIGTERM']);
  await app.listen(environment.port, '0.0.0.0');
}

void bootstrap();
