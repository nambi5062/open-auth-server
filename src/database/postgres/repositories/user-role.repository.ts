import { Inject, Injectable } from '@nestjs/common';
import type { UserRoleRow } from '../../types/user-role.row';
import { IUserRoleRepository } from '../../../modules/user/interfaces/user-role-repository.interface';
import { PG_CLIENT } from '../postgres.client';
import type { PgClient } from '../postgres.client';

interface UserRoleDbRow {
  id: string;
  user_id: string;
  role: string;
  created_at: Date;
  updated_at: Date;
}

function mapUserRole(row: UserRoleDbRow): UserRoleRow {
  return {
    id: row.id,
    userId: row.user_id,
    role: row.role,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

@Injectable()
export class PgUserRoleRepository implements IUserRoleRepository {
  constructor(@Inject(PG_CLIENT) private readonly sql: PgClient) {}

  async listByUserId(userId: string): Promise<UserRoleRow[]> {
    const rows = await this.sql<UserRoleDbRow[]>`
      SELECT id, user_id, role, created_at, updated_at
      FROM user_roles
      WHERE user_id = ${userId}
      ORDER BY created_at ASC
    `;
    return rows.map(mapUserRole);
  }

  async listRoleNames(userId: string): Promise<string[]> {
    const rows = await this.sql<{ role: string }[]>`
      SELECT role FROM user_roles WHERE user_id = ${userId}
    `;
    return rows.map((r) => r.role);
  }

  async add(userId: string, role: string): Promise<UserRoleRow> {
    const rows = await this.sql<UserRoleDbRow[]>`
      INSERT INTO user_roles (user_id, role)
      VALUES (${userId}, ${role})
      ON CONFLICT (user_id, role) DO UPDATE SET updated_at = now()
      RETURNING id, user_id, role, created_at, updated_at
    `;
    const row = rows[0];
    if (!row) throw new Error('Failed to upsert user_role');
    return mapUserRole(row);
  }

  async remove(userId: string, role: string): Promise<void> {
    await this.sql`
      DELETE FROM user_roles WHERE user_id = ${userId} AND role = ${role}
    `;
  }
}
