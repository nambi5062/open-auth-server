import { randomUUID } from 'node:crypto';
import { Schema } from 'mongoose';

export interface SessionDoc {
  _id: string;
  userId: string;
  userAgent: string | null;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revokedReason: string | null;
  updatedAt: Date;
}

export const sessionSchema = new Schema<SessionDoc>(
  {
    _id: { type: String, default: () => randomUUID() },
    userId: { type: String, required: true, index: true },
    userAgent: { type: String, default: null },
    lastUsedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, default: null, maxlength: 32 },
  },
  {
    collection: 'sessions',
    timestamps: true,
    versionKey: false,
  },
);

// Index for finding active sessions before they expire.
sessionSchema.index(
  { expiresAt: 1 },
  { partialFilterExpression: { revokedAt: null } },
);
