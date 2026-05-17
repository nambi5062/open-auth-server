import type { UserRoleRow } from '../../../database/types/user-role.row';

export const USER_ROLE_REPOSITORY = Symbol('USER_ROLE_REPOSITORY');

export interface IUserRoleRepository {
  listByUserId(userId: string): Promise<UserRoleRow[]>;
  listRoleNames(userId: string): Promise<string[]>;
  add(userId: string, role: string): Promise<UserRoleRow>;
  remove(userId: string, role: string): Promise<void>;
}
