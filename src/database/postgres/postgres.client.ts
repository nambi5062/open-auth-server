import {
  FactoryProvider,
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import postgres from 'postgres';
import type { AppConfig } from '../../config/env.schema';

export const PG_CLIENT = Symbol('PG_CLIENT');
export type PgClient = postgres.Sql;

export const postgresClientProvider: FactoryProvider<PgClient> = {
  provide: PG_CLIENT,
  inject: [ConfigService],
  useFactory: (config: ConfigService<AppConfig, true>): PgClient => {
    const url = config.get('DATABASE_URL', { infer: true });
    const sql = postgres(url, {
      max: 10,
      idle_timeout: 30,
      onnotice: () => undefined,
    });
    Logger.log('Postgres client initialized', 'Database');
    return sql;
  },
};

@Injectable()
export class PostgresShutdown implements OnModuleDestroy {
  private readonly logger = new Logger(PostgresShutdown.name);
  constructor(@Inject(PG_CLIENT) private readonly sql: PgClient) {}

  async onModuleDestroy(): Promise<void> {
    try {
      await this.sql.end({ timeout: 5 });
      this.logger.log('Postgres client closed');
    } catch (err) {
      this.logger.error('Error closing Postgres client', err as Error);
    }
  }
}
