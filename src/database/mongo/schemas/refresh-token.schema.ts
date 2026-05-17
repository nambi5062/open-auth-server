import { randomUUID } from 'node:crypto';
import { Schema } from 'mongoose';

export interface RefreshTokenDoc {
  _id: string;
  sessionId: string;
  tokenHash: string;
  parentId: string | null;
  replacedById: string | null;
  issuedAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export const refreshTokenSchema = new Schema<RefreshTokenDoc>(
  {
    _id: { type: String, default: () => randomUUID() },
    sessionId: { type: String, required: true, index: true },
    tokenHash: { type: String, required: true, unique: true, maxlength: 64 },
    parentId: { type: String, default: null },
    replacedById: { type: String, default: null },
    issuedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  {
    collection: 'refresh_tokens',
    timestamps: true,
    versionKey: false,
  },
);
