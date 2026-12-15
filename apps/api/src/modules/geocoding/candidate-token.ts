import { createHmac, timingSafeEqual } from 'node:crypto';
import type { GeocodeMatchLevel } from '../../generated/prisma/enums';

// A geocoding candidate the user may confirm. Signed by the server so a
// client cannot present an arbitrary point as a provider result, and bound
// to target, record, user and the address fingerprint it was found for.
// Stateless: no provider coordinates are stored before the user confirms.
export type CandidatePayload = {
  v: 1;
  target: 'property' | 'project';
  id: string;
  userId: string;
  fingerprint: string;
  lat: number;
  lon: number;
  level: GeocodeMatchLevel;
  confidence: number | null;
  provider: string;
  issuedAt: number;
  expiresAt: number;
};

export const CANDIDATE_TTL_MS = 30 * 60 * 1000;

const b64 = (value: Buffer | string) =>
  Buffer.from(value).toString('base64url');

function key(secret: string) {
  return createHmac('sha256', secret)
    .update('yuva-geocode-candidate-v1')
    .digest();
}

export function signCandidate(payload: CandidatePayload, secret: string) {
  const body = b64(JSON.stringify(payload));
  const mac = createHmac('sha256', key(secret)).update(body).digest();
  return `${body}.${b64(mac)}`;
}

export function readCandidate(
  token: string,
  secret: string,
  now = Date.now(),
): CandidatePayload | null {
  const [body, mac, extra] = token.split('.');
  if (!body || !mac || extra !== undefined) return null;
  const expected = createHmac('sha256', key(secret)).update(body).digest();
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return null;
  }
  try {
    const payload = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as CandidatePayload;
    if (payload.v !== 1 || payload.expiresAt < now) return null;
    return payload;
  } catch {
    return null;
  }
}
