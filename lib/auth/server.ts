import { cookies } from 'next/headers';
import { CognitoError, refresh, verifyIdToken, type Tokens } from './cognito';
import { authEnabled, SIGNED_IN_HINT, type AuthUser } from './config';

const ID = 'aa_id';
const REFRESH = 'aa_refresh';
const MAX_AGE = 30 * 86_400; // matches the app client's 30-day refresh token (docs/DEPLOY-AWS.md)

const base = { path: '/', sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: MAX_AGE } as const;

/** Stores the session in cookies that page scripts can't read. Route handlers only. */
export async function saveSession(t: Tokens): Promise<void> {
  const store = await cookies();
  store.set(ID, t.IdToken, { ...base, httpOnly: true });
  if (t.RefreshToken) {
    store.set(REFRESH, t.RefreshToken, { ...base, httpOnly: true });
    store.set(SIGNED_IN_HINT, '1', base);
  }
}

export async function clearSession(): Promise<void> {
  const store = await cookies();
  for (const name of [ID, REFRESH, SIGNED_IN_HINT]) store.delete(name);
}

export const refreshToken = async (): Promise<string | undefined> => (await cookies()).get(REFRESH)?.value;

/** Server Components can't write cookies. That's fine: the next API call saves the renewed session. */
const ifWritable = (p: Promise<void>) => p.catch(() => {});

/**
 * The signed-in user for this request, or null. The ID token's signature is verified, so it can't be
 * forged; once it expires (hourly) a new one is fetched with the refresh token.
 */
export async function getCurrentUser(): Promise<AuthUser | null> {
  if (!authEnabled) return null;
  const store = await cookies();
  const id = store.get(ID)?.value;
  if (id) {
    try {
      return await verifyIdToken(id);
    } catch {
      // expired or invalid: try the refresh token
    }
  }
  const rt = store.get(REFRESH)?.value;
  if (!rt) return null;
  try {
    const tokens = await refresh(rt);
    const user = await verifyIdToken(tokens.IdToken);
    await ifWritable(saveSession(tokens));
    return user;
  } catch (e) {
    // Revoked or expired: signed out. Anything else (network, throttling) may pass, so keep the cookies.
    if (e instanceof CognitoError && e.code === 'NotAuthorizedException') await ifWritable(clearSession());
    else console.warn('[auth] session refresh failed:', (e as Error).message);
    return null;
  }
}
