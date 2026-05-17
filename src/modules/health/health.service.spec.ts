import { Test } from '@nestjs/testing';
import { HealthService } from './health.service';
import {
  DATABASE_HEALTH,
  IDatabaseHealthCheck,
} from './interfaces/health-check.interface';

async function build(impl: IDatabaseHealthCheck) {
  const moduleRef = await Test.createTestingModule({
    providers: [
      HealthService,
      { provide: DATABASE_HEALTH, useValue: impl },
    ],
  }).compile();
  return moduleRef.get(HealthService);
}

describe('HealthService', () => {
  it('returns ok when the db ping resolves', async () => {
    const service = await build({ ping: jest.fn().mockResolvedValue(undefined) });
    const result = await service.check();
    expect(result).toMatchObject({ ok: true, status: 'ok', db: 'ok' });
    expect(typeof result.uptimeSec).toBe('number');
    expect(typeof result.timestamp).toBe('string');
  });

  it('returns degraded with the error message when the ping rejects', async () => {
    const service = await build({
      ping: jest.fn().mockRejectedValue(new Error('connection refused')),
    });
    const result = await service.check();
    expect(result).toMatchObject({
      ok: false,
      status: 'degraded',
      db: 'unreachable',
      error: 'connection refused',
    });
  });

  it('returns degraded with error "timeout" when ping exceeds 2s', async () => {
    jest.useFakeTimers();
    const ping = jest.fn(
      () => new Promise<void>(() => {}), // never resolves
    );
    const service = await build({ ping });
    const promise = service.check();
    await jest.advanceTimersByTimeAsync(2001);
    const result = await promise;
    expect(result).toMatchObject({
      ok: false,
      status: 'degraded',
      db: 'unreachable',
      error: 'timeout',
    });
    jest.useRealTimers();
  });
});
