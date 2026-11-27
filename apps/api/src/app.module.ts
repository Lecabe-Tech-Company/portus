import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { PrismaService } from './prisma.service';
import { RedisService } from './redis.service';

@Module({
  controllers: [HealthController],
  providers: [PrismaService, RedisService],
})
export class AppModule {}
