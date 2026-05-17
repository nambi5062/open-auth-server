import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { TokenService } from '../token/token.service';
import { UserService } from '../user/user.service';
import { verifyPassword } from '../../utils/hash.util';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { TokenPair } from '../token/interfaces/token-pair.interface';
import type { UserRow } from '../../database/types/user.row';

export interface AuthResult {
  user: PublicUser;
  tokens: TokenPair;
}

export interface PublicUser {
  id: string;
  username: string | null;
  email: string | null;
  defaultRole: string;
  roles: string[];
  metadata: Record<string, unknown>;
  createdAt: Date;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UserService,
    private readonly tokens: TokenService,
  ) {}

  async register(
    dto: RegisterDto,
    ctx: { userAgent?: string | null } = {},
  ): Promise<AuthResult> {
    if (!dto.username && !dto.email) {
      throw new BadRequestException(
        'Either username or email is required',
      );
    }
    const user = await this.users.register({
      username: dto.username ?? null,
      email: dto.email ?? null,
      password: dto.password,
    });
    const roles = await this.users.listRoleNames(user.id);
    const tokens = await this.tokens.issueTokenPair(user.id, roles, ctx);
    return { user: this.toPublic(user, roles), tokens };
  }

  async login(
    dto: LoginDto,
    ctx: { userAgent?: string | null } = {},
  ): Promise<AuthResult> {
    const user = await this.users.findByIdentifier(dto.identifier.trim());
    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('Invalid credentials');
    }
    const ok = await verifyPassword(dto.password, user.passwordHash);
    if (!ok) throw new UnauthorizedException('Invalid credentials');

    const roles = await this.users.listRoleNames(user.id);
    const tokens = await this.tokens.issueTokenPair(user.id, roles, ctx);
    return { user: this.toPublic(user, roles), tokens };
  }

  refresh(rawRefreshToken: string): Promise<TokenPair> {
    return this.tokens.rotate(rawRefreshToken);
  }

  logout(sessionId: string): Promise<void> {
    return this.tokens.revokeSession(sessionId, 'logout');
  }

  async me(userId: string): Promise<PublicUser> {
    const user = await this.users.getById(userId);
    const roles = await this.users.listRoleNames(user.id);
    return this.toPublic(user, roles);
  }

  private toPublic(user: UserRow, roles: string[]): PublicUser {
    return {
      id: user.id,
      username: user.username,
      email: user.email,
      defaultRole: user.defaultRole,
      roles,
      metadata: user.metadata,
      createdAt: user.createdAt,
    };
  }
}
