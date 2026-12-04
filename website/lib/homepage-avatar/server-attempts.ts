import 'server-only';

import { randomUUID } from 'node:crypto';
import { getAvatarConfig, type AvatarConfig, type AvatarProviderConfig } from './server-config';
import { reconcileAvatarClose } from './server-close';

const ATTEMPT_LIFETIME_MS = 5 * 60_000;
const CORPUS_CHECK_INTERVAL_MS = 1_000;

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
  corpusRevision: string;
  closing: boolean;
  corpusChanged: boolean;
  corpusMonitor?: ReturnType<typeof setInterval>;
  resourceSearches: number;
  verifiedSessionId?: string;
};

const server = globalThis as typeof globalThis & {
  homepageAvatarAttempts?: Map<string, AvatarAttempt>;
  homepageAvatarLiveReserved?: boolean;
};
const attempts = server.homepageAvatarAttempts ??= new Map<string, AvatarAttempt>();

function discardExpiredAttempts(now: number) {
  for (const [id, attempt] of attempts) {
    if (attempt.expiresAt > now) continue;
    closeAvatarAttempt(attempt);
    attempts.delete(id);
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
    corpusRevision: config.corpus.revision,
    closing: false,
    corpusChanged: false,
    resourceSearches: 0,
  };
  attempts.set(id, attempt);
  attempt.corpusMonitor = setInterval(() => {
    if (Date.now() >= attempt.expiresAt) {
      discardExpiredAttempts(Date.now());
      return;
    }
    currentAvatarConfig(attempt, config);
  }, CORPUS_CHECK_INTERVAL_MS);
  attempt.corpusMonitor.unref();
  return attempt;
}

export function getAvatarAttempt(id: string, config: AvatarProviderConfig) {
  discardExpiredAttempts(Date.now());
  const attempt = attempts.get(id);
  if (!attempt || attempt.mode !== config.mode || attempt.apiKeyId !== config.apiKeyId ||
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
