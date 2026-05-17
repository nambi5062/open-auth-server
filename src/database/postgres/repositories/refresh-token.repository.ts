import { Inject, Injectable } from '@nestjs/common';
import type { RefreshTokenRow } from '../../types/refresh-token.row';
import type { SessionRow } from '../../types/session.row';
import {
  CreateRefreshTokenInput,
  IRefreshTokenRepository,
  RotateOutcome,
} from '../../../modules/token/interfaces/refresh-token-repository.interface';
import { PG_CLIENT } from '../postgres.client';
import type { PgClient } from '../postgres.client';
import { mapSession } from './session.repository';

interface RefreshTokenDbRow {
  id: string;
  session_id: string;
  token_hash: string;
  parent_id: string | null;
  replaced_by_id: string | null;
  issued_at: Date;
  expires_at: Date;
  used_at: Date | null;
}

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

function mapRefresh(row: RefreshTokenDbRow): RefreshTokenRow {
  return {
    id: row.id,
    sessionId: row.session_id,
    tokenHash: row.token_hash,
    parentId: row.parent_id,
    replacedById: row.replaced_by_id,
    issuedAt: row.issued_at,
    expiresAt: row.expires_at,
    usedAt: row.used_at,
  };
}

@Injectable()
export class PgRefreshTokenRepository implements IRefreshTokenRepository {
  constructor(@Inject(PG_CLIENT) private readonly sql: PgClient) {}

  async create(input: CreateRefreshTokenInput): Promise<RefreshTokenRow> {
    const rows = await this.sql<RefreshTokenDbRow[]>`
      INSERT INTO refresh_tokens (session_id, token_hash, parent_id, expires_at)
      VALUES (${input.sessionId}, ${input.tokenHash}, ${input.parentId}, ${input.expiresAt})
      RETURNING id, session_id, token_hash, parent_id, replaced_by_id, issued_at, expires_at, used_at
    `;
    const row = rows[0];
    if (!row) throw new Error('Failed to insert refresh_token');
    return mapRefresh(row);
  }

  async findByHash(tokenHash: string): Promise<RefreshTokenRow | null> {
    const rows = await this.sql<RefreshTokenDbRow[]>`
      SELECT id, session_id, token_hash, parent_id, replaced_by_id, issued_at, expires_at, used_at
      FROM refresh_tokens
      WHERE token_hash = ${tokenHash}
      LIMIT 1
    `;
    return rows[0] ? mapRefresh(rows[0]) : null;
  }

  async rotate(input: {
    currentHash: string;
    newHash: string;
    newExpiresAt: Date;
  }): Promise<RotateOutcome> {
    return this.sql.begin(async (tx): Promise<RotateOutcome> => {
      const lookup = await tx<RefreshTokenDbRow[]>`
        SELECT id, session_id, token_hash, parent_id, replaced_by_id, issued_at, expires_at, used_at
        FROM refresh_tokens
        WHERE token_hash = ${input.currentHash}
        FOR UPDATE
      `;
      const current = lookup[0];
      if (!current) return { kind: 'not_found' };

      const sessionRows = await tx<SessionDbRow[]>`
        SELECT id, user_id, user_agent, created_at, last_used_at, expires_at, revoked_at, revoked_reason
        FROM sessions
        WHERE id = ${current.session_id}
        FOR UPDATE
      `;
      const session = sessionRows[0];
      if (!session) return { kind: 'not_found' };

      if (session.revoked_at !== null) {
        return { kind: 'session_revoked' };
      }

      if (current.used_at !== null) {
        // Reuse detected — kill the whole family.
        await tx`
          UPDATE sessions
          SET revoked_at = now(), revoked_reason = 'reuse_detected'
          WHERE id = ${session.id} AND revoked_at IS NULL
        `;
        return { kind: 'reuse_detected', sessionId: session.id };
      }

      const now = new Date();
      if (current.expires_at.getTime() <= now.getTime()) {
        return { kind: 'expired' };
      }
      if (session.expires_at.getTime() <= now.getTime()) {
        return { kind: 'session_revoked' };
      }

      // Happy path: mark current used, insert new, link replacement, touch session.
      await tx`
        UPDATE refresh_tokens SET used_at = now() WHERE id = ${current.id}
      `;
      const inserted = await tx<RefreshTokenDbRow[]>`
        INSERT INTO refresh_tokens (session_id, token_hash, parent_id, expires_at)
        VALUES (${current.session_id}, ${input.newHash}, ${current.id}, ${input.newExpiresAt})
        RETURNING id, session_id, token_hash, parent_id, replaced_by_id, issued_at, expires_at, used_at
      `;
      const newToken = inserted[0];
      if (!newToken) throw new Error('Failed to insert rotated refresh_token');

      await tx`
        UPDATE refresh_tokens SET replaced_by_id = ${newToken.id} WHERE id = ${current.id}
      `;
      const touched = await tx<SessionDbRow[]>`
        UPDATE sessions SET last_used_at = now() WHERE id = ${session.id}
        RETURNING id, user_id, user_agent, created_at, last_used_at, expires_at, revoked_at, revoked_reason
      `;

      return {
        kind: 'ok',
        result: {
          session: mapSession(touched[0] ?? session),
          newToken: mapRefresh(newToken),
        },
      };
    }) as Promise<RotateOutcome>;
  }
}
