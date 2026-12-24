export type CoreErrorCode = 'invalid_api_key' | 'stale_notice_version';

/** An expected failure the user can act on. Shells map these to their own error form. */
export class CoreError extends Error {
  readonly code: CoreErrorCode;
  constructor(code: CoreErrorCode, message: string) {
    super(message);
    this.name = 'CoreError';
    this.code = code;
  }
}
