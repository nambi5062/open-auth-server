import { Inject, Injectable } from '@nestjs/common';
import { DATABASE_HEALTH } from './interfaces/health-check.interface';
import type { IDatabaseHealthCheck } from './interfaces/health-check.interface';

export interface HealthResult {
  ok: boolean;
  status: 'ok' | 'degraded';
  db: 'ok' | 'unreachable';
  error?: string;
  uptimeSec: number;
  timestamp: string;
}

const PING_TIMEOUT_MS = 2000;

@Injectable()
export class HealthService {
  constructor(
    @Inject(DATABASE_HEALTH) private readonly db: IDatabaseHealthCheck,
  ) {}

  async check(): Promise<HealthResult> {
    const base = {
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };

    try {
      await this.withTimeout(this.db.ping(), PING_TIMEOUT_MS);
      return { ok: true, status: 'ok', db: 'ok', ...base };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        status: 'degraded',
        db: 'unreachable',
        error,
        ...base,
      };
    }
  }

  private withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
    let timer: NodeJS.Timeout;
    const timeout = new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), ms);
    });
    return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
  }
}
