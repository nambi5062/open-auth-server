import * as bcrypt from 'bcrypt';

export async function hashPassword(
  plain: string,
  cost: number,
): Promise<string> {
  return bcrypt.hash(plain, cost);
}

export async function verifyPassword(
  plain: string,
  hash: string,
): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
