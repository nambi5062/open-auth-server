import { Inject, Injectable } from '@nestjs/common';
import type { IDatabaseHealthCheck } from '../../modules/health/interfaces/health-check.interface';
import { MONGO_CONNECTION } from './mongo.client';
import type { MongoConnection } from './mongo.client';

@Injectable()
export class MongoDatabaseHealthCheck implements IDatabaseHealthCheck {
  constructor(@Inject(MONGO_CONNECTION) private readonly conn: MongoConnection) {}

  async ping(): Promise<void> {
    const db = this.conn.db;
    if (!db) throw new Error('Mongo connection has no db handle');
    await db.admin().ping();
  }
}
