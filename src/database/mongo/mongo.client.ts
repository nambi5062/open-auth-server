import {
  FactoryProvider,
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import mongoose, { Connection } from 'mongoose';
import type { AppConfig } from '../../config/env.schema';

export const MONGO_CONNECTION = Symbol('MONGO_CONNECTION');
export type MongoConnection = Connection;

export const mongoConnectionProvider: FactoryProvider<Promise<MongoConnection>> = {
  provide: MONGO_CONNECTION,
  inject: [ConfigService],
  useFactory: async (
    config: ConfigService<AppConfig, true>,
  ): Promise<MongoConnection> => {
    const uri = config.get('DATABASE_URL', { infer: true });
    const conn = mongoose.createConnection(uri, {
      serverSelectionTimeoutMS: 5000,
      maxPoolSize: 10,
    });
    await conn.asPromise();
    Logger.log('Mongo connection established', 'Database');
    return conn;
  },
};

@Injectable()
export class MongoShutdown implements OnModuleDestroy {
  private readonly logger = new Logger(MongoShutdown.name);
  constructor(@Inject(MONGO_CONNECTION) private readonly conn: MongoConnection) {}

  async onModuleDestroy(): Promise<void> {
    try {
      await this.conn.close();
      this.logger.log('Mongo connection closed');
    } catch (err) {
      this.logger.error('Error closing Mongo connection', err as Error);
    }
  }
}
