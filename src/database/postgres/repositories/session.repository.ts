import { Inject, Injectable } from '@nestjs/common';
import type { SessionRow } from '../../types/session.row';
import {
  CreateSessionInput,
  ISessionRepository,
} from '../../../modules/token/interfaces/session-repository.interface';
import { PG_CLIENT } from '../postgres.client';
import type { PgClient } from '../postgres.client';

interface SessionDbRow {
  id: string;
  user_id: string;
  user_agent: string | null;
  created_at: Date;
  last_used_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
  revoked_reason: string | null;
}

export function mapSession(row: SessionDbRow): SessionRow {
  return {
    id: row.id,
    userId: row.user_id,
    userAgent: row.user_agent,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    revokedReason: row.revoked_reason,
  };
}

@Injectable()
export class PgSessionRepository implements ISessionRepository {
  constructor(@Inject(PG_CLIENT) private readonly sql: PgClient) {}

  async create(input: CreateSessionInput): Promise<SessionRow> {
    const rows = await this.sql<SessionDbRow[]>`
      INSERT INTO sessions (user_id, user_agent, expires_at)
      VALUES (${input.userId}, ${input.userAgent}, ${input.expiresAt})
      RETURNING id, user_id, user_agent, created_at, last_used_at, expires_at, revoked_at, revoked_reason
    `;
    const row = rows[0];
    if (!row) throw new Error('Failed to insert session');
    return mapSession(row);
  }

  async findById(id: string): Promise<SessionRow | null> {
    const rows = await this.sql<SessionDbRow[]>`
      SELECT id, user_id, user_agent, created_at, last_used_at, expires_at, revoked_at, revoked_reason
      FROM sessions
      WHERE id = ${id}
      LIMIT 1
    `;
    return rows[0] ? mapSession(rows[0]) : null;
  }

  async revoke(id: string, reason: string): Promise<void> {
    await this.sql`
      UPDATE sessions
      SET revoked_at = now(), revoked_reason = ${reason}
      WHERE id = ${id} AND revoked_at IS NULL
    `;
  }

  async touch(id: string): Promise<void> {
    await this.sql`UPDATE sessions SET last_used_at = now() WHERE id = ${id}`;
  }
}
