/**
 * Route names used by navigation actions, which `typedRoutes` does not check. Keep in sync with
 * src/app/(app)/_layout.tsx, src/app/(app)/(tabs)/_layout.tsx, src/app/(app)/(tabs)/index.tsx,
 * src/app/reset-password.tsx, src/app/verify-email.tsx and src/navigation/root-navigator.tsx.
 */
export const APP_GROUP = "(app)";
/** The tabs group inside `(app)` (src/app/(app)/(tabs)/_layout.tsx). */
export const APP_TABS = "(tabs)";
export const APP_HOME = "index";
/** = `RESET_PASSWORD_PATH` without the "/" (the route file is src/app/reset-password.tsx). */
export const RESET_PASSWORD_ROUTE = "reset-password";
/** = `VERIFY_EMAIL_PATH` without the "/" (the route file is src/app/verify-email.tsx). */
export const VERIFY_EMAIL_ROUTE = "verify-email";
/** The public account deletion page (the route file is src/app/account-deletion.tsx). */
export const ACCOUNT_DELETION_ROUTE = "account-deletion";
