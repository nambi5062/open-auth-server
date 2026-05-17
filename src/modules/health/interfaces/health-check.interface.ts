export const DATABASE_HEALTH = Symbol('DATABASE_HEALTH');

export interface IDatabaseHealthCheck {
  /**
   * Resolves on success; throws on failure. The caller applies the timeout.
   */
  ping(): Promise<void>;
}
