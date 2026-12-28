/**
 * Amazon Cognito user pool API (server-only). These operations are authorised by the app client id
 * or the user's own token, so no AWS credentials or IAM permissions are needed.
 */
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { COGNITO_CLIENT_ID, COGNITO_USER_POOL_ID, type AuthUser } from './config';

const ENDPOINT = `https://cognito-idp.${COGNITO_USER_POOL_ID.split('_')[0]}.amazonaws.com`;
const ISSUER = `${ENDPOINT}/${COGNITO_USER_POOL_ID}`;

export class CognitoError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

async function call<T = Record<string, unknown>>(operation: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-amz-json-1.1',
      'X-Amz-Target': `AWSCognitoIdentityProviderService.${operation}`,
    },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new CognitoError(String(data.__type ?? 'Unknown').split('#').pop()!, String(data.message ?? data.Message ?? `HTTP ${res.status}`));
  return data as T;
}

export interface Tokens {
  IdToken: string;
  AccessToken: string;
  RefreshToken?: string; // absent when refreshing: the existing one stays valid
}

async function initiate(flow: string, params: Record<string, string>): Promise<Tokens> {
  const r = await call<{ AuthenticationResult?: Tokens; ChallengeName?: string }>('InitiateAuth', {
    AuthFlow: flow,
    ClientId: COGNITO_CLIENT_ID,
    AuthParameters: params,
  });
  // MFA, forced password change and the like have no screens in this app.
  if (!r.AuthenticationResult) throw new CognitoError('UnsupportedChallenge', `Cognito asked for ${r.ChallengeName}`);
  return r.AuthenticationResult;
}

export const signIn = (email: string, password: string) => initiate('USER_PASSWORD_AUTH', { USERNAME: email, PASSWORD: password });
export const refresh = (refreshToken: string) => initiate('REFRESH_TOKEN_AUTH', { REFRESH_TOKEN: refreshToken });

export const signUp = (email: string, password: string, name: string) =>
  call<{ UserConfirmed: boolean }>('SignUp', {
    ClientId: COGNITO_CLIENT_ID,
    Username: email,
    Password: password,
    UserAttributes: [{ Name: 'email', Value: email }, ...(name ? [{ Name: 'name', Value: name }] : [])],
  });
export const confirmSignUp = (email: string, code: string) =>
  call('ConfirmSignUp', { ClientId: COGNITO_CLIENT_ID, Username: email, ConfirmationCode: code });
export const resendCode = (email: string) => call('ResendConfirmationCode', { ClientId: COGNITO_CLIENT_ID, Username: email });

export const forgotPassword = (email: string) => call('ForgotPassword', { ClientId: COGNITO_CLIENT_ID, Username: email });
export const resetPassword = (email: string, code: string, password: string) =>
  call('ConfirmForgotPassword', { ClientId: COGNITO_CLIENT_ID, Username: email, ConfirmationCode: code, Password: password });
export const changePassword = (accessToken: string, current: string, next: string) =>
  call('ChangePassword', { AccessToken: accessToken, PreviousPassword: current, ProposedPassword: next });

export const revoke = (refreshToken: string) => call('RevokeToken', { ClientId: COGNITO_CLIENT_ID, Token: refreshToken });

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

/** Verifies an ID token's signature, issuer, audience and expiry. Throws if anything is off. */
export async function verifyIdToken(token: string): Promise<AuthUser> {
  jwks ??= createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks.json`));
  const { payload } = await jwtVerify(token, jwks, { issuer: ISSUER, audience: COGNITO_CLIENT_ID, algorithms: ['RS256'] });
  if (payload.token_use !== 'id' || !payload.sub) throw new Error('not an ID token');
  const email = String(payload.email ?? '');
  return { id: payload.sub, email, name: String(payload.name ?? '').trim() || email.split('@')[0] };
}
