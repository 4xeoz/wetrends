import 'server-only';

import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { getAvatarConfig, type AvatarConfig, type AvatarProviderConfig } from './server-config';
import { reconcileAvatarClose } from './server-close';

const ATTEMPT_LIFETIME_MS = 5 * 60_000;
const CORPUS_CHECK_INTERVAL_MS = 1_000;

export type AvatarAttempt = {
  id: string;
  label: string;
  browserProofHash: Buffer;
  createdAt: number;
  expiresAt: number;
  mode: AvatarConfig['mode'];
  apiKeyId: string;
  organizationId: string;
  personaId: string;
  knowledgeGroupId: string;
  corpusRevision: string;
  closing: boolean;
  corpusChanged: boolean;
  corpusMonitor?: ReturnType<typeof setInterval>;
  resourceSearches: number;
  verifiedSessionId?: string;
};

const server = globalThis as typeof globalThis & {
  homepageAvatarAttempts?: Map<string, AvatarAttempt>;
  homepageAvatarLiveStartReservations?: number;
};
const attempts = server.homepageAvatarAttempts ??= new Map<string, AvatarAttempt>();

function discardExpiredAttempts(now: number) {
  for (const [id, attempt] of attempts) {
    if (attempt.expiresAt > now) continue;
    closeAvatarAttempt(attempt);
    attempts.delete(id);
  }
}

function attemptCookieName(id: string) {
  return `wetrends-avatar-${id}`;
}

function hashBrowserProof(proof: string) {
  return createHash('sha256').update(proof).digest();
}

export function setAvatarAttemptCookie(response: NextResponse, attempt: AvatarAttempt, proof: string, origin: URL) {
  response.cookies.set(attemptCookieName(attempt.id), proof, {
    httpOnly: true,
    sameSite: 'strict',
    secure: origin.protocol === 'https:',
    path: '/api/homepage-avatar',
    maxAge: ATTEMPT_LIFETIME_MS / 1000,
  });
}

export function reserveAvatarAttempt(config: AvatarConfig) {
  const createdAt = Date.now();
  discardExpiredAttempts(createdAt);
  if (attempts.size >= 30) return null;

  const { voiceStartLimit } = config;
  const liveStartReservations = server.homepageAvatarLiveStartReservations ?? 0;
  if (voiceStartLimit !== null && liveStartReservations >= voiceStartLimit) return null;

  const id = randomUUID();
  const browserProof = randomBytes(32).toString('base64url');
  const attempt: AvatarAttempt = {
    id,
    label: `wetrends-homepage-${id}`,
    browserProofHash: hashBrowserProof(browserProof),
    createdAt,
    expiresAt: createdAt + ATTEMPT_LIFETIME_MS,
    mode: config.mode,
    apiKeyId: config.apiKeyId,
    organizationId: config.organizationId,
    personaId: config.personaId,
    knowledgeGroupId: config.knowledgeGroupId,
    corpusRevision: config.corpus.revision,
    closing: false,
    corpusChanged: false,
    resourceSearches: 0,
  };
  attempts.set(id, attempt);
  // Keep the cumulative count even after mint failure, hangup, or attempt expiry.
  if (voiceStartLimit !== null) server.homepageAvatarLiveStartReservations = liveStartReservations + 1;
  attempt.corpusMonitor = setInterval(() => {
    if (Date.now() >= attempt.expiresAt) {
      discardExpiredAttempts(Date.now());
      return;
    }
    currentAvatarConfig(attempt, config);
  }, CORPUS_CHECK_INTERVAL_MS);
  attempt.corpusMonitor.unref();
  return { attempt, browserProof };
}

export function getAvatarAttempt(request: NextRequest, id: string, config: AvatarProviderConfig) {
  discardExpiredAttempts(Date.now());
  const attempt = attempts.get(id);
  const proof = request.cookies.get(attemptCookieName(id))?.value;
  if (!attempt || !proof || !/^[a-z0-9_-]{43}$/i.test(proof) ||
    !attempt.browserProofHash || !timingSafeEqual(attempt.browserProofHash, hashBrowserProof(proof)) || attempt.mode !== config.mode || attempt.apiKeyId !== config.apiKeyId ||
    attempt.organizationId !== config.organizationId || attempt.personaId !== config.personaId ||
    attempt.knowledgeGroupId !== config.knowledgeGroupId) {
    return null;
  }
  return attempt;
}

export function closeAvatarAttempt(attempt: AvatarAttempt) {
  attempt.closing = true;
  clearInterval(attempt.corpusMonitor);
  attempt.corpusMonitor = undefined;
}

export function currentAvatarConfig(
  attempt: AvatarAttempt,
  provider: AvatarProviderConfig,
  config?: AvatarConfig | null,
) {
  if (attempt.closing || Date.now() >= attempt.expiresAt) return null;
  const current = config === undefined ? getAvatarConfig(provider) : config;
  if (current?.corpus.revision === attempt.corpusRevision) return current;

  attempt.corpusChanged = true;
  closeAvatarAttempt(attempt);
  // Reconcile even when the visitor hasn't issued another request.
  void reconcileAvatarClose(provider, attempt);
  return null;
}
