import { generateOpaqueToken, sha256Hex, timingSafeEqualHex } from './token.util';

describe('token.util', () => {
  describe('generateOpaqueToken', () => {
    it('produces unique tokens at scale', () => {
      const seen = new Set<string>();
      for (let i = 0; i < 1000; i++) {
        seen.add(generateOpaqueToken());
      }
      expect(seen.size).toBe(1000);
    });

    it('uses base64url alphabet only', () => {
      const t = generateOpaqueToken();
      expect(t).toMatch(/^[A-Za-z0-9_-]+$/);
    });

    it('default size yields >=40 chars', () => {
      expect(generateOpaqueToken().length).toBeGreaterThanOrEqual(40);
    });
  });

  describe('sha256Hex', () => {
    it('matches the known SHA-256 vector for "abc"', () => {
      expect(sha256Hex('abc')).toBe(
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      );
    });

    it('is deterministic', () => {
      expect(sha256Hex('hello')).toBe(sha256Hex('hello'));
    });

    it('differs for different inputs', () => {
      expect(sha256Hex('a')).not.toBe(sha256Hex('b'));
    });
  });

  describe('timingSafeEqualHex', () => {
    it('returns true for equal hex strings', () => {
      const h = sha256Hex('payload');
      expect(timingSafeEqualHex(h, h)).toBe(true);
    });

    it('returns false for different equal-length hex', () => {
      expect(timingSafeEqualHex(sha256Hex('a'), sha256Hex('b'))).toBe(false);
    });

    it('returns false for different-length inputs', () => {
      expect(timingSafeEqualHex('abcd', 'abcdef')).toBe(false);
    });
  });
});
