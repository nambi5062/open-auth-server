import { DynamicModule, Global, Logger, Module, Provider } from '@nestjs/common';
import { DATABASE_HEALTH } from '../modules/health/interfaces/health-check.interface';
import { REFRESH_TOKEN_REPOSITORY } from '../modules/token/interfaces/refresh-token-repository.interface';
import { SESSION_REPOSITORY } from '../modules/token/interfaces/session-repository.interface';
import { USER_REPOSITORY } from '../modules/user/interfaces/user-repository.interface';
import { USER_ROLE_REPOSITORY } from '../modules/user/interfaces/user-role-repository.interface';
import {
  MongoShutdown,
  mongoConnectionProvider,
} from './mongo/mongo.client';
import { MongoDatabaseHealthCheck } from './mongo/mongo.health';
import { mongoModelsProvider } from './mongo/mongo.models';
import { MongoRefreshTokenRepository } from './mongo/repositories/refresh-token.repository';
import { MongoSessionRepository } from './mongo/repositories/session.repository';
import { MongoUserRepository } from './mongo/repositories/user.repository';
import { MongoUserRoleRepository } from './mongo/repositories/user-role.repository';
import {
  PostgresShutdown,
  postgresClientProvider,
} from './postgres/postgres.client';
import { PgDatabaseHealthCheck } from './postgres/postgres.health';
import { PgRefreshTokenRepository } from './postgres/repositories/refresh-token.repository';
import { PgSessionRepository } from './postgres/repositories/session.repository';
import { PgUserRepository } from './postgres/repositories/user.repository';
import { PgUserRoleRepository } from './postgres/repositories/user-role.repository';

type SupportedProvider = 'postgresql' | 'mongodb';

const exportedTokens = [
  USER_REPOSITORY,
  USER_ROLE_REPOSITORY,
  SESSION_REPOSITORY,
  REFRESH_TOKEN_REPOSITORY,
  DATABASE_HEALTH,
];

function postgresProviders(): Provider[] {
  return [
    postgresClientProvider,
    PostgresShutdown,
    { provide: USER_REPOSITORY, useClass: PgUserRepository },
    { provide: USER_ROLE_REPOSITORY, useClass: PgUserRoleRepository },
    { provide: SESSION_REPOSITORY, useClass: PgSessionRepository },
    { provide: REFRESH_TOKEN_REPOSITORY, useClass: PgRefreshTokenRepository },
    { provide: DATABASE_HEALTH, useClass: PgDatabaseHealthCheck },
  ];
}

function mongoProviders(): Provider[] {
  return [
    mongoConnectionProvider,
    mongoModelsProvider,
    MongoShutdown,
    { provide: USER_REPOSITORY, useClass: MongoUserRepository },
    { provide: USER_ROLE_REPOSITORY, useClass: MongoUserRoleRepository },
    { provide: SESSION_REPOSITORY, useClass: MongoSessionRepository },
    { provide: REFRESH_TOKEN_REPOSITORY, useClass: MongoRefreshTokenRepository },
    { provide: DATABASE_HEALTH, useClass: MongoDatabaseHealthCheck },
  ];
}

@Global()
@Module({})
export class DatabaseModule {
  static forRoot(): DynamicModule {
    const raw = process.env.DATABASE_PROVIDER;
    if (raw !== 'postgresql' && raw !== 'mongodb') {
      throw new Error(
        `DATABASE_PROVIDER must be one of "postgresql" or "mongodb" — got "${raw ?? '(unset)'}". ` +
          `Make sure your .env is loaded (import 'dotenv/config' in main.ts) before AppModule resolves its imports.`,
      );
    }
    const provider: SupportedProvider = raw;
    Logger.log(`Database provider: ${provider}`, 'Database');

    const providers =
      provider === 'postgresql' ? postgresProviders() : mongoProviders();

    return {
      module: DatabaseModule,
      providers,
      exports: exportedTokens,
    };
  }
}
