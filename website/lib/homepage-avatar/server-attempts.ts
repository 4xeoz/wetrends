import 'server-only';

import { randomUUID } from 'node:crypto';
import type { AvatarConfig } from './server-config';

const ATTEMPT_LIFETIME_MS = 5 * 60_000;

export type AvatarAttempt = {
  id: string;
  label: string;
  createdAt: number;
  expiresAt: number;
  mode: AvatarConfig['mode'];
  apiKeyId: string;
  organizationId: string;
  personaId: string;
  knowledgeGroupId: string;
  documentId: string;
  sourceRevision: string;
  closing: boolean;
  resourceSearches: number;
  sessionHint?: string;
  verifiedSessionId?: string;
};

const server = globalThis as typeof globalThis & {
  homepageAvatarAttempts?: Map<string, AvatarAttempt>;
  homepageAvatarLiveReserved?: boolean;
};
const attempts = server.homepageAvatarAttempts ??= new Map<string, AvatarAttempt>();

function discardExpiredAttempts(now: number) {
  for (const [id, attempt] of attempts) {
    if (attempt.expiresAt <= now) attempts.delete(id);
  }
}

export function reserveAvatarAttempt(config: AvatarConfig) {
  const createdAt = Date.now();
  discardExpiredAttempts(createdAt);
  if (config.mode === 'live' && server.homepageAvatarLiveReserved) return null;
  if (attempts.size >= 30) return null;
  if (config.mode === 'live') server.homepageAvatarLiveReserved = true;

  const id = randomUUID();
  const attempt: AvatarAttempt = {
    id,
    label: `wetrends-homepage-${id}`,
    createdAt,
    expiresAt: createdAt + ATTEMPT_LIFETIME_MS,
    mode: config.mode,
    apiKeyId: config.apiKeyId,
    organizationId: config.organizationId,
    personaId: config.personaId,
    knowledgeGroupId: config.knowledgeGroupId,
    documentId: config.documentId,
    sourceRevision: config.sourceRevision,
    closing: false,
    resourceSearches: 0,
  };
  attempts.set(id, attempt);
  return attempt;
}

export function getAvatarAttempt(id: string, config: AvatarConfig) {
  discardExpiredAttempts(Date.now());
  const attempt = attempts.get(id);
  if (!attempt || attempt.mode !== config.mode || attempt.apiKeyId !== config.apiKeyId ||
    attempt.organizationId !== config.organizationId || attempt.personaId !== config.personaId ||
    attempt.knowledgeGroupId !== config.knowledgeGroupId || attempt.documentId !== config.documentId ||
    attempt.sourceRevision !== config.sourceRevision) {
    return null;
  }
  return attempt;
}

export function closeAvatarAttempt(attempt: AvatarAttempt, sessionHint?: string) {
  attempt.closing = true;
  if (sessionHint && !attempt.sessionHint) attempt.sessionHint = sessionHint;
}
