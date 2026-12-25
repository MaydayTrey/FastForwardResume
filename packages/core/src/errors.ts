export type CoreErrorCode =
  | 'invalid_api_key'
  | 'stale_notice_version'
  | 'not_found'
  | 'unsupported_file'
  | 'file_too_large'
  | 'no_text_found'
  | 'text_too_long'
  | 'text_not_confirmed'
  | 'no_target'
  | 'unknown_title'
  | 'invalid_name'
  | 'duplicate_name'
  | 'invalid_date'
  | 'invalid_stage'
  | 'invalid_merge'
  | 'invalid_settings'
  | 'invalid_listing'
  | 'duplicate_listing'
  | 'invalid_board'
  | 'invalid_source_key'
  | 'duplicate_board'
  | 'source_unavailable'
  | 'target_missing'
  | 'profile_missing'
  | 'already_applied'
  | 'listing_too_short'
  | 'analysis_not_ready'
  | 'roadmap_not_ready'
  | 'over_cost_cap'
  | 'notice_not_acknowledged'
  | 'api_key_missing'
  | 'api_key_rejected'
  | 'model_out_of_credit'
  | 'model_rate_limited'
  | 'model_unavailable'
  | 'model_refused'
  | 'model_output_invalid';

/** An expected failure the user can act on. Shells map these to their own error form. */
export class CoreError extends Error {
  readonly code: CoreErrorCode;
  constructor(code: CoreErrorCode, message: string) {
    super(message);
    this.name = 'CoreError';
    this.code = code;
  }
}
