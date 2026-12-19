/** Support panel login code (part 12): 6 digits, 10 min TTL, at most 5 attempts, one use. */
export const ADMIN_CODE_TTL_MINUTES = 10;
export const ADMIN_CODE_MAX_ATTEMPTS = 5;

/** Admin session: 30 min idle (`last_seen_at`) and 8 h absolute (`expires_at = created_at + 8 h`). */
export const ADMIN_SESSION_IDLE_MINUTES = 30;
export const ADMIN_SESSION_TTL_HOURS = 8;

/** Latest actions returned by `GET /admin/actions`. */
export const ADMIN_ACTIONS_PAGE_SIZE = 100;

/** Maximum length of an action's reason (same as the `admin_actions_reason_length` check). */
export const ADMIN_REASON_MAX_LENGTH = 500;
