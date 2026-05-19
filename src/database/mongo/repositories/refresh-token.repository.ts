import { Inject, Injectable } from '@nestjs/common';
import type { RefreshTokenRow } from '../../types/refresh-token.row';
import type {
  CreateRefreshTokenInput,
  IRefreshTokenRepository,
  RotateOutcome,
} from '../../../modules/token/interfaces/refresh-token-repository.interface';
import { MONGO_CONNECTION } from '../mongo.client';
import type { MongoConnection } from '../mongo.client';
import { MONGO_MODELS } from '../mongo.models';
import type { MongoModels } from '../mongo.models';
import type { RefreshTokenDoc } from '../schemas/refresh-token.schema';
import { mapSession } from './session.repository';

function mapRefresh(doc: RefreshTokenDoc): RefreshTokenRow {
  return {
    id: doc._id.toString(),
    sessionId: doc.sessionId,
    tokenHash: doc.tokenHash,
    parentId: doc.parentId,
    replacedById: doc.replacedById,
    issuedAt: doc.issuedAt,
    expiresAt: doc.expiresAt,
    usedAt: doc.usedAt,
  };
}

@Injectable()
export class MongoRefreshTokenRepository implements IRefreshTokenRepository {
  constructor(
    @Inject(MONGO_CONNECTION) private readonly conn: MongoConnection,
    @Inject(MONGO_MODELS) private readonly models: MongoModels,
  ) {}

  async create(input: CreateRefreshTokenInput): Promise<RefreshTokenRow> {
    const now = new Date();
    const doc = await this.models.RefreshToken.create({
      sessionId: input.sessionId,
      tokenHash: input.tokenHash,
      parentId: input.parentId,
      issuedAt: now,
      expiresAt: input.expiresAt,
    });
    return mapRefresh(doc.toObject() as RefreshTokenDoc);
  }

  async findByHash(tokenHash: string): Promise<RefreshTokenRow | null> {
    const doc = await this.models.RefreshToken.findOne({
      tokenHash,
    }).lean<RefreshTokenDoc>();
    return doc ? mapRefresh(doc) : null;
  }

  async rotate(input: {
    currentHash: string;
    newHash: string;
    newExpiresAt: Date;
  }): Promise<RotateOutcome> {
    const session = await this.conn.startSession();
    try {
      let outcome: RotateOutcome = { kind: 'not_found' };
      await session.withTransaction(async () => {
        const current = await this.models.RefreshToken.findOne({
          tokenHash: input.currentHash,
        })
          .session(session)
          .lean<RefreshTokenDoc>();

        if (!current) {
          outcome = { kind: 'not_found' };
          return;
        }

        const sessionDoc = await this.models.Session.findById(current.sessionId)
          .session(session)
          .lean();
        if (!sessionDoc) {
          outcome = { kind: 'not_found' };
          return;
        }

        if (sessionDoc.revokedAt !== null) {
          outcome = { kind: 'session_revoked' };
          return;
        }

        if (current.usedAt !== null) {
          await this.models.Session.updateOne(
            { _id: sessionDoc._id, revokedAt: null },
            { $set: { revokedAt: new Date(), revokedReason: 'reuse_detected' } },
            { session },
          );
          outcome = { kind: 'reuse_detected', sessionId: sessionDoc._id.toString() };
          return;
        }

        const now = new Date();
        if (current.expiresAt.getTime() <= now.getTime()) {
          outcome = { kind: 'expired' };
          return;
        }
        if (sessionDoc.expiresAt.getTime() <= now.getTime()) {
          outcome = { kind: 'session_revoked' };
          return;
        }

        // Happy path.
        await this.models.RefreshToken.updateOne(
          { _id: current._id },
          { $set: { usedAt: now } },
          { session },
        );

        const insertedDocs = await this.models.RefreshToken.create(
          [
            {
              sessionId: current.sessionId,
              tokenHash: input.newHash,
              parentId: current._id.toString(),
              issuedAt: now,
              expiresAt: input.newExpiresAt,
            },
          ],
          { session },
        );
        const inserted = insertedDocs[0]?.toObject() as RefreshTokenDoc;

        await this.models.RefreshToken.updateOne(
          { _id: current._id },
          { $set: { replacedById: inserted._id.toString() } },
          { session },
        );
        const touched = await this.models.Session.findOneAndUpdate(
          { _id: sessionDoc._id },
          { $set: { lastUsedAt: now } },
          { session, new: true },
        ).lean();

        outcome = {
          kind: 'ok',
          result: {
            session: mapSession(touched ?? (sessionDoc as never)),
            newToken: mapRefresh(inserted),
          },
        };
      });
      return outcome;
    } finally {
      await session.endSession();
    }
  }
}
