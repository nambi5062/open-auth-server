import { Inject, Injectable } from '@nestjs/common';
import type { IDatabaseHealthCheck } from '../../modules/health/interfaces/health-check.interface';
import { PG_CLIENT } from './postgres.client';
import type { PgClient } from './postgres.client';

@Injectable()
export class PgDatabaseHealthCheck implements IDatabaseHealthCheck {
  constructor(@Inject(PG_CLIENT) private readonly sql: PgClient) {}

  async ping(): Promise<void> {
    await this.sql`SELECT 1`;
  }
}
