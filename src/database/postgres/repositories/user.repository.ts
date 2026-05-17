import { Inject, Injectable } from '@nestjs/common';
import type { UserRow } from '../../types/user.row';
import {
  CreateUserInput,
  IUserRepository,
} from '../../../modules/user/interfaces/user-repository.interface';
import { PG_CLIENT } from '../postgres.client';
import type { PgClient } from '../postgres.client';

interface UserDbRow {
  id: string;
  username: string | null;
  email: string | null;
  password_hash: string | null;
  default_role: string;
  metadata: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
}

function mapUser(row: UserDbRow): UserRow {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    passwordHash: row.password_hash,
    defaultRole: row.default_role,
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

@Injectable()
export class PgUserRepository implements IUserRepository {
  constructor(@Inject(PG_CLIENT) private readonly sql: PgClient) {}

  async findById(id: string): Promise<UserRow | null> {
    const rows = await this.sql<UserDbRow[]>`
      SELECT id, username, email, password_hash, default_role, metadata, created_at, updated_at
      FROM users
      WHERE id = ${id}
      LIMIT 1
    `;
    return rows[0] ? mapUser(rows[0]) : null;
  }

  async findByIdentifier(identifier: string): Promise<UserRow | null> {
    const lowered = identifier.toLowerCase();
    const rows = await this.sql<UserDbRow[]>`
      SELECT id, username, email, password_hash, default_role, metadata, created_at, updated_at
      FROM users
      WHERE username = ${lowered} OR email = ${lowered}
      LIMIT 1
    `;
    return rows[0] ? mapUser(rows[0]) : null;
  }

  async findByEmail(email: string): Promise<UserRow | null> {
    const rows = await this.sql<UserDbRow[]>`
      SELECT id, username, email, password_hash, default_role, metadata, created_at, updated_at
      FROM users
      WHERE email = ${email.toLowerCase()}
      LIMIT 1
    `;
    return rows[0] ? mapUser(rows[0]) : null;
  }

  async findByUsername(username: string): Promise<UserRow | null> {
    const rows = await this.sql<UserDbRow[]>`
      SELECT id, username, email, password_hash, default_role, metadata, created_at, updated_at
      FROM users
      WHERE username = ${username.toLowerCase()}
      LIMIT 1
    `;
    return rows[0] ? mapUser(rows[0]) : null;
  }

  async createWithDefaultRole(input: CreateUserInput): Promise<UserRow> {
    const username = input.username ? input.username.toLowerCase() : null;
    const email = input.email ? input.email.toLowerCase() : null;

    return this.sql.begin(async (tx) => {
      const inserted = await tx<UserDbRow[]>`
        INSERT INTO users (username, email, password_hash, default_role)
        VALUES (${username}, ${email}, ${input.passwordHash}, ${input.defaultRole})
        RETURNING id, username, email, password_hash, default_role, metadata, created_at, updated_at
      `;
      const user = inserted[0];
      if (!user) {
        throw new Error('Failed to insert user row');
      }

      await tx`
        INSERT INTO user_roles (user_id, role)
        VALUES (${user.id}, ${input.defaultRole})
        ON CONFLICT (user_id, role) DO NOTHING
      `;

      return mapUser(user);
    });
  }
}
