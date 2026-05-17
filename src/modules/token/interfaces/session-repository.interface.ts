import type { SessionRow } from '../../../database/types/session.row';

export const SESSION_REPOSITORY = Symbol('SESSION_REPOSITORY');

export interface CreateSessionInput {
  userId: string;
  userAgent: string | null;
  expiresAt: Date;
}

export interface ISessionRepository {
  create(input: CreateSessionInput): Promise<SessionRow>;
  findById(id: string): Promise<SessionRow | null>;
  revoke(id: string, reason: string): Promise<void>;
  touch(id: string): Promise<void>;
}
