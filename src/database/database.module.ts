import {
  Global,
  Inject,
  Logger,
  Module,
  OnModuleInit,
  Provider,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/env.schema';
import { DATABASE_HEALTH } from '../modules/health/interfaces/health-check.interface';
import { REFRESH_TOKEN_REPOSITORY } from '../modules/token/interfaces/refresh-token-repository.interface';
import { SESSION_REPOSITORY } from '../modules/token/interfaces/session-repository.interface';
import { USER_REPOSITORY } from '../modules/user/interfaces/user-repository.interface';
import { USER_ROLE_REPOSITORY } from '../modules/user/interfaces/user-role-repository.interface';
import {
  PostgresShutdown,
  postgresClientProvider,
} from './postgres/postgres.client';
import { PgDatabaseHealthCheck } from './postgres/postgres.health';
import { PgRefreshTokenRepository } from './postgres/repositories/refresh-token.repository';
import { PgSessionRepository } from './postgres/repositories/session.repository';
import { PgUserRepository } from './postgres/repositories/user.repository';
import { PgUserRoleRepository } from './postgres/repositories/user-role.repository';

/**
 * Repository bindings are currently Postgres-only. When a second provider
 * (mongo) lands, swap these bindings inside a switch on DATABASE_PROVIDER.
 * Services depend only on the interface tokens, so nothing outside this file
 * needs to change.
 */
const postgresProviders: Provider[] = [
  postgresClientProvider,
  PostgresShutdown,
  { provide: USER_REPOSITORY, useClass: PgUserRepository },
  { provide: USER_ROLE_REPOSITORY, useClass: PgUserRoleRepository },
  { provide: SESSION_REPOSITORY, useClass: PgSessionRepository },
  { provide: REFRESH_TOKEN_REPOSITORY, useClass: PgRefreshTokenRepository },
  { provide: DATABASE_HEALTH, useClass: PgDatabaseHealthCheck },
];

@Global()
@Module({
  providers: [...postgresProviders],
  exports: [
    USER_REPOSITORY,
    USER_ROLE_REPOSITORY,
    SESSION_REPOSITORY,
    REFRESH_TOKEN_REPOSITORY,
    DATABASE_HEALTH,
  ],
})
export class DatabaseModule implements OnModuleInit {
  private readonly logger = new Logger(DatabaseModule.name);
  constructor(
    @Inject(ConfigService)
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  onModuleInit(): void {
    const provider = this.config.get('DATABASE_PROVIDER', { infer: true });
    if (provider !== 'postgresql') {
      throw new Error(
        `DATABASE_PROVIDER="${provider}" is not implemented yet. Only "postgresql" is wired.`,
      );
    }
    this.logger.log(`Database provider: ${provider}`);
  }
}
