import { Schema, Types } from 'mongoose';

export interface UserDoc {
  _id: Types.ObjectId;
  username: string | null;
  email: string | null;
  passwordHash: string | null;
  defaultRole: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export const userSchema = new Schema<UserDoc>(
  {
    username: { type: String, default: null, maxlength: 50 },
    email: { type: String, default: null, maxlength: 255 },
    passwordHash: { type: String, default: null, maxlength: 255 },
    defaultRole: { type: String, required: true, maxlength: 32 },
    metadata: { type: Schema.Types.Mixed, default: () => ({}) },
  },
  {
    collection: 'users',
    timestamps: true,
    versionKey: false,
  },
);

userSchema.index(
  { username: 1 },
  { unique: true, partialFilterExpression: { username: { $type: 'string' } } },
);
userSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string' } } },
);
