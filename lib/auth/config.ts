/**
 * User accounts run on Amazon Cognito (email + password). These two ids are public by design; the app
 * client has no secret. The browser never talks to Cognito: it calls /api/auth/*, which does.
 * Leave either blank and the app runs without accounts (sign-in UI hidden).
 */
export const COGNITO_USER_POOL_ID = process.env.NEXT_PUBLIC_COGNITO_USER_POOL_ID ?? ''; // <region>_<id>
export const COGNITO_CLIENT_ID = process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID ?? '';

export const authEnabled = Boolean(COGNITO_USER_POOL_ID && COGNITO_CLIENT_ID);

export const MIN_PASSWORD = 8;

/** Readable by the browser (holds no secret): tells it whether asking the server for the user is worthwhile. */
export const SIGNED_IN_HINT = 'aa_signed_in';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

/** Only allow same-site relative paths as post-login destinations (no open redirects). */
export function safeNext(next: string | null | undefined, fallback = '/'): string {
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : fallback;
}
