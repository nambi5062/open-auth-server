import { FactoryProvider } from '@nestjs/common';
import { Model } from 'mongoose';
import { MONGO_CONNECTION } from './mongo.client';
import type { MongoConnection } from './mongo.client';
import { userSchema, UserDoc } from './schemas/user.schema';
import { userRoleSchema, UserRoleDoc } from './schemas/user-role.schema';
import { sessionSchema, SessionDoc } from './schemas/session.schema';
import {
  refreshTokenSchema,
  RefreshTokenDoc,
} from './schemas/refresh-token.schema';

export const MONGO_MODELS = Symbol('MONGO_MODELS');

export interface MongoModels {
  User: Model<UserDoc>;
  UserRole: Model<UserRoleDoc>;
  Session: Model<SessionDoc>;
  RefreshToken: Model<RefreshTokenDoc>;
}

export const mongoModelsProvider: FactoryProvider<MongoModels> = {
  provide: MONGO_MODELS,
  inject: [MONGO_CONNECTION],
  useFactory: (conn: MongoConnection): MongoModels => ({
    User: conn.model<UserDoc>('User', userSchema),
    UserRole: conn.model<UserRoleDoc>('UserRole', userRoleSchema),
    Session: conn.model<SessionDoc>('Session', sessionSchema),
    RefreshToken: conn.model<RefreshTokenDoc>('RefreshToken', refreshTokenSchema),
  }),
};
