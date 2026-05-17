import {
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { AppConfig } from '../../config/env.schema';
import { SESSION_REPOSITORY } from './interfaces/session-repository.interface';
import type { ISessionRepository } from './interfaces/session-repository.interface';
import { REFRESH_TOKEN_REPOSITORY } from './interfaces/refresh-token-repository.interface';
import type { IRefreshTokenRepository } from './interfaces/refresh-token-repository.interface';
import { USER_ROLE_REPOSITORY } from '../user/interfaces/user-role-repository.interface';
import type { IUserRoleRepository } from '../user/interfaces/user-role-repository.interface';
import { TokenPair } from './interfaces/token-pair.interface';
import { generateOpaqueToken, sha256Hex } from '../../utils/token.util';
import { addDays, addMinutes } from '../../utils/time.util';
import { JwtPayload } from '../auth/types/jwt-payload.type';

interface IssueContext {
  userAgent?: string | null;
}

@Injectable()
export class TokenService {
  private readonly logger = new Logger(TokenService.name);

  constructor(
    @Inject(ConfigService)
    private readonly config: ConfigService<AppConfig, true>,
    private readonly jwt: JwtService,
    @Inject(SESSION_REPOSITORY)
    private readonly sessions: ISessionRepository,
    @Inject(REFRESH_TOKEN_REPOSITORY)
    private readonly refreshTokens: IRefreshTokenRepository,
    @Inject(USER_ROLE_REPOSITORY)
    private readonly userRoles: IUserRoleRepository,
  ) {}

  async issueTokenPair(
    userId: string,
    roles: string[],
    ctx: IssueContext = {},
  ): Promise<TokenPair> {
    const now = new Date();
    const sessionTtlDays = this.config.get('SESSION_TTL_DAYS', { infer: true });
    const refreshTtlDays = this.config.get('REFRESH_TOKEN_TTL_DAYS', {
      infer: true,
    });

    const session = await this.sessions.create({
      userId,
      userAgent: ctx.userAgent ?? null,
      expiresAt: addDays(now, sessionTtlDays),
    });

    const refreshRaw = generateOpaqueToken();
    const refreshExpiresAt = addDays(now, refreshTtlDays);
    await this.refreshTokens.create({
      sessionId: session.id,
      tokenHash: sha256Hex(refreshRaw),
      parentId: null,
      expiresAt: refreshExpiresAt,
    });

    return this.signPair(userId, session.id, roles, refreshRaw, refreshExpiresAt);
  }

  async rotate(rawRefreshToken: string): Promise<TokenPair> {
    const now = new Date();
    const refreshTtlDays = this.config.get('REFRESH_TOKEN_TTL_DAYS', {
      infer: true,
    });
    const newExpiresAt = addDays(now, refreshTtlDays);
    const newRaw = generateOpaqueToken();

    const outcome = await this.refreshTokens.rotate({
      currentHash: sha256Hex(rawRefreshToken),
      newHash: sha256Hex(newRaw),
      newExpiresAt,
    });

    switch (outcome.kind) {
      case 'not_found':
      case 'expired':
      case 'session_revoked':
        throw new UnauthorizedException('Invalid refresh token');
      case 'reuse_detected':
        this.logger.warn(
          `Refresh token reuse detected — session ${outcome.sessionId} revoked`,
        );
        throw new UnauthorizedException('Invalid refresh token');
      case 'ok': {
        const { session, newToken } = outcome.result;
        const freshRoles = await this.userRoles.listRoleNames(session.userId);
        return this.signPair(
          session.userId,
          session.id,
          freshRoles,
          newRaw,
          newToken.expiresAt,
        );
      }
    }
  }

  async revokeSession(
    sessionId: string,
    reason: 'logout' | 'admin',
  ): Promise<void> {
    await this.sessions.revoke(sessionId, reason);
  }

  async verifyAccessToken(jwt: string): Promise<JwtPayload> {
    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(jwt);
    } catch {
      throw new UnauthorizedException('Invalid access token');
    }
    const session = await this.sessions.findById(payload.sid);
    if (!session || session.revokedAt !== null) {
      throw new UnauthorizedException('Session is no longer active');
    }
    if (session.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException('Session expired');
    }
    return payload;
  }

  private async signPair(
    userId: string,
    sessionId: string,
    roles: string[],
    refreshRaw: string,
    refreshExpiresAt: Date,
  ): Promise<TokenPair> {
    const accessTtlMin = this.config.get('ACCESS_TOKEN_TTL_MIN', {
      infer: true,
    });
    const payload: JwtPayload = { sub: userId, sid: sessionId, roles };
    const accessToken = await this.jwt.signAsync(payload, {
      expiresIn: `${accessTtlMin}m`,
    });
    return {
      accessToken,
      refreshToken: refreshRaw,
      accessTokenExpiresAt: addMinutes(new Date(), accessTtlMin),
      refreshTokenExpiresAt: refreshExpiresAt,
    };
  }
}
