import { validateEnv } from './env.schema';

const base = {
  DATABASE_PROVIDER: 'postgresql',
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  JWT_SECRET: 'a-strong-secret-1234567890',
  AUTH_DEFAULT_ROLE: 'user',
  AUTH_ALLOWED_ROLES: 'user,admin',
};

describe('env.schema validateEnv', () => {
  it('accepts a valid configuration', () => {
    const cfg = validateEnv({ ...base });
    expect(cfg.AUTH_ALLOWED_ROLES).toEqual(['user', 'admin']);
    expect(cfg.AUTH_DEFAULT_ROLE).toBe('user');
    expect(cfg.DATABASE_PROVIDER).toBe('postgresql');
  });

  it('rejects when AUTH_DEFAULT_ROLE is not in AUTH_ALLOWED_ROLES', () => {
    expect(() =>
      validateEnv({ ...base, AUTH_DEFAULT_ROLE: 'root' }),
    ).toThrow(/AUTH_DEFAULT_ROLE.*must be a member/);
  });

  it('rejects an unknown DATABASE_PROVIDER', () => {
    expect(() =>
      validateEnv({ ...base, DATABASE_PROVIDER: 'sqlite' }),
    ).toThrow();
  });

  it('rejects a JWT_SECRET that is too short', () => {
    expect(() => validateEnv({ ...base, JWT_SECRET: 'short' })).toThrow();
  });

  it('coerces numeric env values', () => {
    const cfg = validateEnv({
      ...base,
      ACCESS_TOKEN_TTL_MIN: '30',
      BCRYPT_COST: '10',
    });
    expect(cfg.ACCESS_TOKEN_TTL_MIN).toBe(30);
    expect(cfg.BCRYPT_COST).toBe(10);
  });
});
