import 'dotenv/config';
import mongoose from 'mongoose';
import { refreshTokenSchema } from '../src/database/mongo/schemas/refresh-token.schema';
import { sessionSchema } from '../src/database/mongo/schemas/session.schema';
import { userSchema } from '../src/database/mongo/schemas/user.schema';
import { userRoleSchema } from '../src/database/mongo/schemas/user-role.schema';

const MONGO_NAMESPACE_EXISTS = 48;

const modelSpecs = [
  { name: 'User', schema: userSchema, collection: 'users' },
  { name: 'UserRole', schema: userRoleSchema, collection: 'user_roles' },
  { name: 'Session', schema: sessionSchema, collection: 'sessions' },
  { name: 'RefreshToken', schema: refreshTokenSchema, collection: 'refresh_tokens' },
] as const;

async function main(): Promise<void> {
  const uri = process.env.DATABASE_URL;
  if (!uri) {
    throw new Error('DATABASE_URL is not set — populate .env before running db:mongo:init');
  }
  if (process.env.DATABASE_PROVIDER && process.env.DATABASE_PROVIDER !== 'mongodb') {
    console.warn(
      `[mongo-init] DATABASE_PROVIDER=${process.env.DATABASE_PROVIDER} (not "mongodb") — proceeding anyway against DATABASE_URL`,
    );
  }

  const conn = mongoose.createConnection(uri, {
    serverSelectionTimeoutMS: 5000,
    maxPoolSize: 5,
  });
  await conn.asPromise();
  console.log(`[mongo-init] connected to ${conn.name}`);

  try {
    for (const spec of modelSpecs) {
      const model = conn.model(spec.name, spec.schema);

      try {
        await model.createCollection();
      } catch (err) {
        const code = (err as { code?: number }).code;
        if (code !== MONGO_NAMESPACE_EXISTS) throw err;
      }

      await model.syncIndexes();
      const indexes = await model.listIndexes();
      console.log(
        `[mongo-init] ${spec.collection}: collection ready, indexes synced (n=${indexes.length})`,
      );
    }
  } finally {
    await conn.close();
  }
}

main()
  .then(() => {
    console.log('[mongo-init] done');
    process.exit(0);
  })
  .catch((err: unknown) => {
    console.error('[mongo-init] failed:', err);
    process.exit(1);
  });
