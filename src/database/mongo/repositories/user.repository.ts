import { Inject, Injectable } from '@nestjs/common';
import type { UserRow } from '../../types/user.row';
import { USER_REPOSITORY } from '../../../modules/user/interfaces/user-repository.interface';
import type {
  CreateUserInput,
  IUserRepository,
} from '../../../modules/user/interfaces/user-repository.interface';
import { MONGO_CONNECTION } from '../mongo.client';
import type { MongoConnection } from '../mongo.client';
import { MONGO_MODELS } from '../mongo.models';
import type { MongoModels } from '../mongo.models';
import type { UserDoc } from '../schemas/user.schema';

function mapUser(doc: UserDoc): UserRow {
  return {
    id: doc._id.toString(),
    username: doc.username,
    email: doc.email,
    passwordHash: doc.passwordHash,
    defaultRole: doc.defaultRole,
    metadata: (doc.metadata as Record<string, unknown>) ?? {},
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

// Marker token so we can register the class without colliding with USER_REPOSITORY.
export const MONGO_USER_REPOSITORY_CLASS = USER_REPOSITORY;

@Injectable()
export class MongoUserRepository implements IUserRepository {
  constructor(
    @Inject(MONGO_CONNECTION) private readonly conn: MongoConnection,
    @Inject(MONGO_MODELS) private readonly models: MongoModels,
  ) {}

  async findById(id: string): Promise<UserRow | null> {
    const doc = await this.models.User.findById(id).lean<UserDoc>();
    return doc ? mapUser(doc) : null;
  }

  async findByIdentifier(identifier: string): Promise<UserRow | null> {
    const lowered = identifier.toLowerCase();
    const doc = await this.models.User.findOne({
      $or: [{ username: lowered }, { email: lowered }],
    }).lean<UserDoc>();
    return doc ? mapUser(doc) : null;
  }

  async findByEmail(email: string): Promise<UserRow | null> {
    const doc = await this.models.User.findOne({
      email: email.toLowerCase(),
    }).lean<UserDoc>();
    return doc ? mapUser(doc) : null;
  }

  async findByUsername(username: string): Promise<UserRow | null> {
    const doc = await this.models.User.findOne({
      username: username.toLowerCase(),
    }).lean<UserDoc>();
    return doc ? mapUser(doc) : null;
  }

  async createWithDefaultRole(input: CreateUserInput): Promise<UserRow> {
    const username = input.username ? input.username.toLowerCase() : null;
    const email = input.email ? input.email.toLowerCase() : null;

    const session = await this.conn.startSession();
    try {
      let created: UserDoc | null = null;
      await session.withTransaction(async () => {
        const docs = await this.models.User.create(
          [
            {
              username,
              email,
              passwordHash: input.passwordHash,
              defaultRole: input.defaultRole,
            },
          ],
          { session },
        );
        created = docs[0]?.toObject() as UserDoc;
        const userIdStr = created._id.toString();
        await this.models.UserRole.updateOne(
          { userId: userIdStr, role: input.defaultRole },
          { $setOnInsert: { userId: userIdStr, role: input.defaultRole } },
          { upsert: true, session },
        );
      });
      if (!created) throw new Error('User creation produced no document');
      return mapUser(created);
    } finally {
      await session.endSession();
    }
  }
}
