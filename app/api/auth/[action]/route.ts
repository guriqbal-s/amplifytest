import { NextRequest, NextResponse } from 'next/server';
import * as cognito from '@/lib/auth/cognito';
import { authEnabled, MIN_PASSWORD } from '@/lib/auth/config';
import { clearSession, getCurrentUser, refreshToken, saveSession } from '@/lib/auth/server';
import { dbEnsureUser, dbUpdateUser } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
const fail = (error: string, status = 400, code?: string) => reply({ error, code }, status);

const MESSAGES: Record<string, string> = {
  NotAuthorizedException: 'Wrong email or password.',
  UserNotFoundException: 'Wrong email or password.',
  UsernameExistsException: 'An account with this email already exists. Try signing in.',
  UserNotConfirmedException: 'Please confirm your email first.',
  CodeMismatchException: 'That code is not right. Check it and try again.',
  ExpiredCodeException: 'That code has expired. Request a new one.',
  LimitExceededException: 'Too many attempts. Please wait a while and try again.',
  TooManyRequestsException: 'Too many attempts. Please wait a few minutes and try again.',
  TooManyFailedAttemptsException: 'Too many attempts. Please wait a few minutes and try again.',
  CodeDeliveryFailureException: "We couldn't send the email. Please try again later.",
  UserLambdaValidationException: 'Sign-up was refused.',
};

type Body = Record<string, unknown>;
const str = (b: Body, k: string) => (typeof b[k] === 'string' ? (b[k] as string) : '');
const email = (b: Body) => str(b, 'email').trim().toLowerCase();

async function startSession(address: string, password: string) {
  const tokens = await cognito.signIn(address, password);
  const user = await cognito.verifyIdToken(tokens.IdToken);
  // Reports and bookmarks reference this row. If the database is down, GET /api/auth/me retries.
  await dbEnsureUser(user).catch((e) => console.error('[auth] profile not saved:', e.message));
  await saveSession(tokens);
}

const ACTIONS: Record<string, (b: Body) => Promise<Response>> = {
  async signin(b) {
    await startSession(email(b), str(b, 'password'));
    return reply({ ok: true });
  },
  async signup(b) {
    const r = await cognito.signUp(email(b), str(b, 'password'), str(b, 'name').trim().slice(0, 60));
    if (!r.UserConfirmed) return reply({ ok: true, needsCode: true });
    await startSession(email(b), str(b, 'password'));
    return reply({ ok: true });
  },
  async confirm(b) {
    await cognito.confirmSignUp(email(b), str(b, 'code').trim());
    await startSession(email(b), str(b, 'password'));
    return reply({ ok: true });
  },
  async resend(b) {
    await cognito.resendCode(email(b));
    return reply({ ok: true });
  },
  async forgot(b) {
    try {
      await cognito.forgotPassword(email(b));
    } catch (e) {
      // Don't reveal whether the address has an account.
      const hidden = ['UserNotFoundException', 'InvalidParameterException', 'NotAuthorizedException'];
      if (!(e instanceof cognito.CognitoError && hidden.includes(e.code))) throw e;
    }
    return reply({ ok: true });
  },
  async reset(b) {
    try {
      await cognito.resetPassword(email(b), str(b, 'code').trim(), str(b, 'password'));
    } catch (e) {
      if (e instanceof cognito.CognitoError && e.code === 'UserNotFoundException') return fail(MESSAGES.CodeMismatchException);
      throw e;
    }
    await startSession(email(b), str(b, 'password'));
    return reply({ ok: true });
  },
  async password(b) {
    const rt = await refreshToken();
    if (!rt || !(await getCurrentUser())) return fail('Please sign in again.', 401);
    const { AccessToken } = await cognito.refresh(rt);
    try {
      await cognito.changePassword(AccessToken, str(b, 'current'), str(b, 'password'));
    } catch (e) {
      if (e instanceof cognito.CognitoError && e.code === 'NotAuthorizedException') return fail('Your current password is wrong.');
      throw e;
    }
    return reply({ ok: true });
  },
  async profile(b) {
    const user = await getCurrentUser();
    if (!user) return fail('Please sign in again.', 401);
    const name = typeof b.name === 'string' ? b.name.trim().slice(0, 60) : undefined;
    if (name === '') return fail('Enter a name.');
    const alerts = typeof b.alerts === 'boolean' ? b.alerts : undefined;
    if (!(await dbEnsureUser(user))) return fail('The database is not configured.', 503);
    await dbUpdateUser(user.id, { name, alerts });
    return reply({ ok: true });
  },
  async signout() {
    const rt = await refreshToken();
    if (rt) await cognito.revoke(rt).catch((e) => console.warn('[auth] revoke failed:', e.message));
    await clearSession();
    return reply({ ok: true });
  },
};

type Context = { params: Promise<{ action: string }> };

export async function POST(req: NextRequest, { params }: Context) {
  const { action } = await params;
  if (!Object.hasOwn(ACTIONS, action)) return fail('not found', 404);
  if (!authEnabled) return fail('Accounts are not enabled on this server.', 503);
  // Other sites can't send this content type without a CORS preflight, which blocks cross-site sign-in/out.
  if (!req.headers.get('content-type')?.startsWith('application/json')) return fail('expected JSON', 415);
  const body = ((await req.json().catch(() => null)) ?? {}) as Body;
  if (['signup', 'reset', 'password'].includes(action) && str(body, 'password').length < MIN_PASSWORD) {
    return fail(`Use at least ${MIN_PASSWORD} characters for your password.`);
  }
  try {
    return await ACTIONS[action](body);
  } catch (e) {
    if (e instanceof cognito.CognitoError) {
      if (MESSAGES[e.code]) return fail(MESSAGES[e.code], 400, e.code);
      // These explain which rule the input broke, e.g. the pool's password policy.
      if (e.code === 'InvalidPasswordException' || e.code === 'InvalidParameterException') return fail(e.message);
    }
    console.error(`[auth] ${action} failed:`, e);
    return fail('Something went wrong. Please try again.', 502);
  }
}

/** GET /api/auth/me: the signed-in user, or { user: null }. */
export async function GET(_req: NextRequest, { params }: Context) {
  if ((await params).action !== 'me') return fail('not found', 404);
  const user = await getCurrentUser();
  if (!user) return reply({ user: null });
  const profile = await dbEnsureUser(user).catch(() => null);
  return reply({ user: { ...user, name: profile?.name || user.name } });
}
