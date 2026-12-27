import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AdminModule } from './admin/admin.module.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { BoardsModule } from './boards/boards.module.js';
import { MetricsModule } from './metrics/metrics.module.js';
import { AppConfigService, ConfigModule } from './config/config.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';
import { PublicApiModule } from './public-api/public-api.module.js';
import { SignUpModule } from './sign-up/sign-up.module.js';
import { CspReportController } from './csp/csp-report.controller.js';
import { HealthController } from './health.controller.js';
import { LoggingModule } from './logging/logging.module.js';
import { BackendReadiness } from './readiness.js';

@Module({
  imports: [
    ConfigModule,
    LoggingModule,
    MetricsModule,
    AuthModule,
    BoardsModule,
    AdminModule,
    RealtimeModule,
    PublicApiModule,
    SignUpModule,
  ],
  controllers: [AppController, HealthController, CspReportController],
  providers: [
    AppService,
    {
      provide: BackendReadiness,
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) =>
        new BackendReadiness(config.get('BUSINESS_BACKEND_URL')),
    },
  ],
})
export class AppModule {}
