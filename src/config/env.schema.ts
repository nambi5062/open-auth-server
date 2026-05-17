import { z } from 'zod';

const csvList = z
  .string()
  .min(1)
  .transform((s) => s.split(',').map((p) => p.trim()).filter(Boolean))
  .pipe(z.array(z.string().min(1)).min(1));

export const envSchema = z
  .object({
    PORT: z.coerce.number().int().positive().default(3004),
    ALLOWED_ORIGINS: z.string().default('*'),

    DATABASE_PROVIDER: z.enum(['postgresql', 'mongodb']),
    DATABASE_URL: z.string().min(1),

    JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
    ACCESS_TOKEN_TTL_MIN: z.coerce.number().int().positive().default(15),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
    SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),

    AUTH_DEFAULT_ROLE: z.string().min(1),
    AUTH_ALLOWED_ROLES: csvList,

    BCRYPT_COST: z.coerce.number().int().min(4).max(15).default(12),
  })
  .superRefine((env, ctx) => {
    if (!env.AUTH_ALLOWED_ROLES.includes(env.AUTH_DEFAULT_ROLE)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AUTH_DEFAULT_ROLE'],
        message: `AUTH_DEFAULT_ROLE "${env.AUTH_DEFAULT_ROLE}" must be a member of AUTH_ALLOWED_ROLES [${env.AUTH_ALLOWED_ROLES.join(', ')}]`,
      });
    }
  });

export type AppConfig = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): AppConfig {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return result.data;
}
