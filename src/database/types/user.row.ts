export interface UserRow {
  id: string;
  username: string | null;
  email: string | null;
  passwordHash: string | null;
  defaultRole: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}
