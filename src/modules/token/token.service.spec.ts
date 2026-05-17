import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { TokenService } from './token.service';
import { REFRESH_TOKEN_REPOSITORY } from './interfaces/refresh-token-repository.interface';
import { SESSION_REPOSITORY } from './interfaces/session-repository.interface';
import { USER_ROLE_REPOSITORY } from '../user/interfaces/user-role-repository.interface';

const configValues: Record<string, unknown> = {
  ACCESS_TOKEN_TTL_MIN: 15,
  REFRESH_TOKEN_TTL_DAYS: 7,
  SESSION_TTL_DAYS: 30,
  JWT_SECRET: 'test-secret-1234567890abc',
};

const fakeConfig = {
  get: (key: string) => configValues[key],
};

function makeJwt() {
  return new JwtService({
    secret: configValues.JWT_SECRET as string,
    signOptions: { algorithm: 'HS256' },
  });
}

describe('TokenService.rotate (policy)', () => {
  async function build(refreshRotate: jest.Mock) {
    const sessions = {
      create: jest.fn(),
      findById: jest.fn(),
      revoke: jest.fn(),
      touch: jest.fn(),
    };
    const refreshTokens = {
      create: jest.fn(),
      findByHash: jest.fn(),
      rotate: refreshRotate,
    };
    const userRoles = {
      listByUserId: jest.fn(),
      listRoleNames: jest.fn().mockResolvedValue(['user']),
      add: jest.fn(),
      remove: jest.fn(),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        TokenService,
        { provide: ConfigService, useValue: fakeConfig },
        { provide: JwtService, useValue: makeJwt() },
        { provide: SESSION_REPOSITORY, useValue: sessions },
        { provide: REFRESH_TOKEN_REPOSITORY, useValue: refreshTokens },
        { provide: USER_ROLE_REPOSITORY, useValue: userRoles },
      ],
    }).compile();
    return {
      service: moduleRef.get(TokenService),
      sessions,
      refreshTokens,
      userRoles,
    };
  }

  it('rejects unknown refresh tokens', async () => {
    const { service } = await build(jest.fn().mockResolvedValue({ kind: 'not_found' }));
    await expect(service.rotate('whatever')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects expired refresh tokens', async () => {
    const { service } = await build(jest.fn().mockResolvedValue({ kind: 'expired' }));
    await expect(service.rotate('whatever')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects when session is revoked', async () => {
    const { service } = await build(
      jest.fn().mockResolvedValue({ kind: 'session_revoked' }),
    );
    await expect(service.rotate('whatever')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects on reuse detection', async () => {
    const { service } = await build(
      jest
        .fn()
        .mockResolvedValue({ kind: 'reuse_detected', sessionId: 'sess-1' }),
    );
    await expect(service.rotate('whatever')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('returns a fresh pair on the happy path', async () => {
    const expiresAt = new Date(Date.now() + 86_400_000);
    const { service, userRoles } = await build(
      jest.fn().mockResolvedValue({
        kind: 'ok',
        result: {
          session: {
            id: 'sess-1',
            userId: 'user-1',
            userAgent: null,
            createdAt: new Date(),
            lastUsedAt: new Date(),
            expiresAt: new Date(Date.now() + 3_600_000),
            revokedAt: null,
            revokedReason: null,
          },
          newToken: {
            id: 'rt-2',
            sessionId: 'sess-1',
            tokenHash: 'h',
            parentId: 'rt-1',
            replacedById: null,
            issuedAt: new Date(),
            expiresAt,
            usedAt: null,
          },
        },
      }),
    );
    const pair = await service.rotate('whatever');
    expect(pair.accessToken).toEqual(expect.any(String));
    expect(pair.refreshToken).toEqual(expect.any(String));
    expect(pair.refreshTokenExpiresAt).toEqual(expiresAt);
    expect(userRoles.listRoleNames).toHaveBeenCalledWith('user-1');
  });
});
