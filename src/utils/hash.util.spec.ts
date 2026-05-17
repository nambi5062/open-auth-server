import { hashPassword, verifyPassword } from './hash.util';

describe('hash.util', () => {
  // low cost for fast tests
  const cost = 4;

  it('round-trips a password correctly', async () => {
    const hash = await hashPassword('correct horse battery staple', cost);
    await expect(
      verifyPassword('correct horse battery staple', hash),
    ).resolves.toBe(true);
  });

  it('rejects the wrong password', async () => {
    const hash = await hashPassword('s3cret', cost);
    await expect(verifyPassword('wrong', hash)).resolves.toBe(false);
  });

  it('produces a different hash for the same password (random salt)', async () => {
    const a = await hashPassword('same', cost);
    const b = await hashPassword('same', cost);
    expect(a).not.toBe(b);
  });
});
