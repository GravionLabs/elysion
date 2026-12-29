import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { HealthController } from './health.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { LoggingModule } from './logging/logging.module.js';
import { ConnectionMetrics } from './metrics/connection-metrics.js';
import { MetricsController } from './metrics/metrics.controller.js';
import { MetricsService } from './metrics/metrics.service.js';
import { SaveMetrics } from './metrics/save-metrics.js';
import { DocumentRelay } from './document/document-relay.js';
import { InternalTokenSigner } from './auth/internal-token-signer.js';
import { loadConfig } from './config/config.js';
import { HttpMembershipSource, MembershipSource } from './membership/membership-source.js';
import {
  MEMBERSHIP_OPTIONS,
  MembershipWatcher,
  membershipOptionsFromEnv,
} from './membership/membership-watcher.js';
import { PersistenceModule } from './persistence/persistence.module.js';
import { PresenceRelay } from './presence/presence-relay.js';
import { BackendReadiness } from './readiness.js';
import { RedisModule } from './redis/redis.module.js';
import { InternalVotingController } from './voting/internal-voting.controller.js';
import { InternalSaveController } from './persistence/internal-save.controller.js';
import { InternalRestoreController } from './persistence/internal-restore.controller.js';
import { InternalElementsController } from './persistence/internal-elements.controller.js';
import { ClientSender } from './yjs/client-sender.js';
import { CONNECTION_OPTIONS, connectionOptionsFromEnv } from './yjs/connection-options.js';
import { ConnectionWatcher } from './yjs/connection-watcher.js';
import { YjsGateway } from './yjs/yjs.gateway.js';
import {
  PERSISTENCE_OPTIONS,
  YjsRoomRegistry,
  persistenceOptionsFromEnv,
} from './yjs/yjs-room-registry.js';

@Module({
  imports: [LoggingModule, AuthModule, RedisModule, PersistenceModule],
  controllers: [
    AppController,
    HealthController,
    MetricsController,
    InternalVotingController,
    InternalSaveController,
    InternalRestoreController,
    InternalElementsController,
  ],
  providers: [
    AppService,
    MetricsService,
    SaveMetrics,
    ConnectionMetrics,
    ConnectionWatcher,
    ClientSender,
    YjsGateway,
    YjsRoomRegistry,
    PresenceRelay,
    DocumentRelay,
    MembershipWatcher,
    {
      provide: MembershipSource,
      useFactory: () =>
        new HttpMembershipSource(
          new InternalTokenSigner(loadConfig(process.env).internalApiSecret),
        ),
    },
    {
      provide: BackendReadiness,
      useFactory: () =>
        new BackendReadiness(process.env.BUSINESS_BACKEND_URL ?? 'http://localhost:5174'),
    },
    { provide: CONNECTION_OPTIONS, useFactory: connectionOptionsFromEnv },
    { provide: MEMBERSHIP_OPTIONS, useFactory: membershipOptionsFromEnv },
    { provide: PERSISTENCE_OPTIONS, useFactory: persistenceOptionsFromEnv },
  ],
})
export class AppModule {}
