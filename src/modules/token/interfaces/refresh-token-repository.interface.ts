import type { RefreshTokenRow } from '../../../database/types/refresh-token.row';
import type { SessionRow } from '../../../database/types/session.row';

export const REFRESH_TOKEN_REPOSITORY = Symbol('REFRESH_TOKEN_REPOSITORY');

export interface CreateRefreshTokenInput {
  sessionId: string;
  tokenHash: string;
  parentId: string | null;
  expiresAt: Date;
}

export interface RotateResult {
  session: SessionRow;
  newToken: RefreshTokenRow;
}

export type RotateOutcome =
  | { kind: 'ok'; result: RotateResult }
  | { kind: 'not_found' }
  | { kind: 'expired' }
  | { kind: 'session_revoked' }
  | { kind: 'reuse_detected'; sessionId: string };

export interface IRefreshTokenRepository {
  create(input: CreateRefreshTokenInput): Promise<RefreshTokenRow>;
  findByHash(tokenHash: string): Promise<RefreshTokenRow | null>;

  /**
   * Atomically rotates a refresh token:
   *   - look up by hash
   *   - validate not expired, session not revoked, not already used
   *   - mark current row used, insert new row, link replaced_by, touch session.last_used_at
   *   - on detected reuse (used_at already set), revoke whole session and return reuse_detected
   */
  rotate(input: {
    currentHash: string;
    newHash: string;
    newExpiresAt: Date;
  }): Promise<RotateOutcome>;
}
