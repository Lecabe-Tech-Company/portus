import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { AccountController } from './account/account.controller';
import { AdminController } from './admin/admin.controller';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { CatalogController } from './catalog/catalog.controller';
import { CompanyController } from './company/company.controller';
import { MailerService } from './common/mailer.service';
import { RedisService } from './common/redis.service';
import { SessionGuard } from './common/session';
import { GrantsController } from './grants/grants.controller';
import { HealthController } from './health.controller';
import { InstallationsController, UpstreamOAuthController } from './installations/installations.controller';
import { InstallationsService } from './installations/installations.service';
import { JobsService } from './jobs.service';
import { LogsController } from './logs/logs.controller';
import { ConsentController } from './oauth/consent.controller';
import { RestEndpointsController } from './rest-endpoints/rest-endpoints.controller';
import { StoredValuesController } from './stored-values/stored-values.controller';
import { SkillsController } from './skills/skills.controller';
import { SkillsService } from './skills/skills.service';
import { RestEndpointsService } from './rest-endpoints/rest-endpoints.service';
import { RestImportController } from './rest-endpoints/rest-import.controller';
import { RestImportService } from './rest-endpoints/rest-import.service';
import { RestApiDefinitionsController } from './rest-services/rest-api-definitions.controller';
import { RestServiceOAuthCallbackController, RestServicesController } from './rest-services/rest-services.controller';
import { RestServicesService } from './rest-services/rest-services.service';
import { ToolRefreshService } from './tool-refresh.service';

@Module({
  imports: [ScheduleModule.forRoot()],
  controllers: [
    HealthController,
    AuthController,
    AccountController,
    InstallationsController,
    UpstreamOAuthController,
    CatalogController,
    CompanyController,
    GrantsController,
    LogsController,
    ConsentController,
    AdminController,
    RestServiceOAuthCallbackController,
    RestServicesController,
    RestApiDefinitionsController,
    RestImportController,
    RestEndpointsController,
    StoredValuesController,
    SkillsController,
  ],
  providers: [
    RedisService,
    MailerService,
    AuthService,
    InstallationsService,
    RestServicesService,
    RestImportService,
    RestEndpointsService,
    JobsService,
    ToolRefreshService,
    SkillsService,
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
})
export class AppModule {}
