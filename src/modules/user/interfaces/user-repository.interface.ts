import type { UserRow } from '../../../database/types/user.row';

export const USER_REPOSITORY = Symbol('USER_REPOSITORY');

export interface CreateUserInput {
  username: string | null;
  email: string | null;
  passwordHash: string;
  defaultRole: string;
}

export interface IUserRepository {
  findById(id: string): Promise<UserRow | null>;
  findByIdentifier(identifier: string): Promise<UserRow | null>;
  findByEmail(email: string): Promise<UserRow | null>;
  findByUsername(username: string): Promise<UserRow | null>;
  /**
   * Creates a user row AND inserts a matching row in user_roles for defaultRole,
   * inside a single transaction. Returns the created user.
   */
  createWithDefaultRole(input: CreateUserInput): Promise<UserRow>;
}
