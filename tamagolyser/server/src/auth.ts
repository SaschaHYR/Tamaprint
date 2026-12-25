import { createRemoteJWKSet, jwtVerify } from 'jose';

const JWKS_URL = 'https://auth.sprintray.com/.well-known/jwks.json';
const ISSUER   = 'https://auth.sprintray.com/';
const AUDIENCE = 'https://apps.sprintray.com/';

const jwks = createRemoteJWKSet(new URL(JWKS_URL));

export interface SprintRayTokenClaims {
  sub: string;
  email?: string;
  sessionId?: string;
}

/** Verify a SprintRay Bearer token and return claims. Throws on failure. */
export async function verifyToken(authHeader: string | undefined): Promise<SprintRayTokenClaims> {
  if (!authHeader?.startsWith('Bearer ')) throw new Error('Missing Bearer token');
  const token = authHeader.slice(7);
  const { payload } = await jwtVerify(token, jwks, { issuer: ISSUER, audience: AUDIENCE });
  if (typeof payload.sub !== 'string') throw new Error('No sub in token');
  return {
    sub: payload.sub,
    email: typeof payload['email'] === 'string' ? payload['email'] : undefined,
    sessionId: typeof payload['session_id'] === 'string' ? payload['session_id'] : undefined,
  };
}
