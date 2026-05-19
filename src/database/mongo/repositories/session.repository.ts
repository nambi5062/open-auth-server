import { Inject, Injectable } from '@nestjs/common';
import type { SessionRow } from '../../types/session.row';
import type {
  CreateSessionInput,
  ISessionRepository,
} from '../../../modules/token/interfaces/session-repository.interface';
import { MONGO_MODELS } from '../mongo.models';
import type { MongoModels } from '../mongo.models';
import type { SessionDoc } from '../schemas/session.schema';

export function mapSession(doc: SessionDoc): SessionRow {
  return {
    id: doc._id.toString(),
    userId: doc.userId,
    userAgent: doc.userAgent,
    createdAt: doc.createdAt,
    lastUsedAt: doc.lastUsedAt,
    expiresAt: doc.expiresAt,
    revokedAt: doc.revokedAt,
    revokedReason: doc.revokedReason,
  };
}

@Injectable()
export class MongoSessionRepository implements ISessionRepository {
  constructor(@Inject(MONGO_MODELS) private readonly models: MongoModels) {}

  async create(input: CreateSessionInput): Promise<SessionRow> {
    const now = new Date();
    const doc = await this.models.Session.create({
      userId: input.userId,
      userAgent: input.userAgent,
      lastUsedAt: now,
      expiresAt: input.expiresAt,
    });
    return mapSession(doc.toObject() as SessionDoc);
  }

  async findById(id: string): Promise<SessionRow | null> {
    const doc = await this.models.Session.findById(id).lean<SessionDoc>();
    return doc ? mapSession(doc) : null;
  }

  async revoke(id: string, reason: string): Promise<void> {
    await this.models.Session.updateOne(
      { _id: id, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: reason } },
    );
  }

  async touch(id: string): Promise<void> {
    await this.models.Session.updateOne(
      { _id: id },
      { $set: { lastUsedAt: new Date() } },
    );
  }
}
