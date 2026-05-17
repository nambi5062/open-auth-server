import { sql } from 'drizzle-orm';
import {
  check,
  jsonb,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    username: varchar('username', { length: 50 }),
    email: varchar('email', { length: 255 }),
    passwordHash: varchar('password_hash', { length: 255 }),
    defaultRole: varchar('default_role', { length: 32 }).notNull(),
    metadata: jsonb('metadata').notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex('users_username_uidx').on(t.username),
    uniqueIndex('users_email_uidx').on(t.email),
    check(
      'users_identifier_check',
      sql`${t.username} IS NOT NULL OR ${t.email} IS NOT NULL`,
    ),
  ],
);
