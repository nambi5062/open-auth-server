import { randomUUID } from 'node:crypto';
import { Schema } from 'mongoose';

export interface UserRoleDoc {
  _id: string;
  userId: string;
  role: string;
  createdAt: Date;
  updatedAt: Date;
}

export const userRoleSchema = new Schema<UserRoleDoc>(
  {
    _id: { type: String, default: () => randomUUID() },
    userId: { type: String, required: true, index: true },
    role: { type: String, required: true, maxlength: 32 },
  },
  {
    collection: 'user_roles',
    timestamps: true,
    versionKey: false,
  },
);

userRoleSchema.index({ userId: 1, role: 1 }, { unique: true });
