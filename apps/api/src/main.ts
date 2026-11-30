import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { json } from 'express';
import { AppModule } from './app.module';
import { csrfGuard } from './common/csrf';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Traefik (Coolify) -> Caddy -> api: confia só em proxies de rede privada.
  app.set('trust proxy', 'loopback, uniquelocal');
  app.disable('x-powered-by');
  app.use(cookieParser());
  app.use(csrfGuard);
  // Especificações OpenAPI/Swagger/Postman podem chegar a 1.5 MiB; demais rotas seguem limitadas a 256 KiB.
  app.use('/api/rest-endpoints/import', json({ limit: '2mb' }));
  app.useBodyParser('json', { limit: '256kb' });
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT ?? 3001), '0.0.0.0');
}

void bootstrap();
