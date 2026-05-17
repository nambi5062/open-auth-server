import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../config/env.schema';
import type { UserRow } from '../../database/types/user.row';
import { hashPassword } from '../../utils/hash.util';
import { USER_REPOSITORY } from './interfaces/user-repository.interface';
import type { IUserRepository } from './interfaces/user-repository.interface';
import { USER_ROLE_REPOSITORY } from './interfaces/user-role-repository.interface';
import type { IUserRoleRepository } from './interfaces/user-role-repository.interface';

export interface RegisterUserInput {
  username?: string | null;
  email?: string | null;
  password: string;
}

@Injectable()
export class UserService {
  constructor(
    @Inject(ConfigService)
    private readonly config: ConfigService<AppConfig, true>,
    @Inject(USER_REPOSITORY) private readonly users: IUserRepository,
    @Inject(USER_ROLE_REPOSITORY) private readonly userRoles: IUserRoleRepository,
  ) {}

  async getById(id: string): Promise<UserRow> {
    const user = await this.users.findById(id);
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  findByIdentifier(identifier: string): Promise<UserRow | null> {
    return this.users.findByIdentifier(identifier);
  }

  listRoleNames(userId: string): Promise<string[]> {
    return this.userRoles.listRoleNames(userId);
  }

  async register(input: RegisterUserInput): Promise<UserRow> {
    const username = input.username ? input.username.trim().toLowerCase() : null;
    const email = input.email ? input.email.trim().toLowerCase() : null;
    if (!username && !email) {
      throw new ConflictException(
        'At least one of username or email is required',
      );
    }

    if (username) {
      const taken = await this.users.findByUsername(username);
      if (taken) throw new ConflictException('Username is already taken');
    }
    if (email) {
      const taken = await this.users.findByEmail(email);
      if (taken) throw new ConflictException('Email is already registered');
    }

    const cost = this.config.get('BCRYPT_COST', { infer: true });
    const defaultRole = this.config.get('AUTH_DEFAULT_ROLE', { infer: true });
    const passwordHash = await hashPassword(input.password, cost);

    return this.users.createWithDefaultRole({
      username,
      email,
      passwordHash,
      defaultRole,
    });
  }
}
