export interface RefreshTokenRow {
  id: string;
  sessionId: string;
  tokenHash: string;
  parentId: string | null;
  replacedById: string | null;
  issuedAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
}
