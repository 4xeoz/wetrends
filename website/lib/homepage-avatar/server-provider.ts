import 'server-only';

import { z } from 'zod';
import { SESSION_TOKEN_LIFETIME_SECONDS, UUID_PATTERN } from './contract';
import { initialResource, isInitialResourceQuery } from './initial-resource';
import type { AvatarAttempt } from './server-attempts';
import type { AvatarConfig } from './server-config';
import { respondAsAnam } from './server-substitute';

const ANAM_ORIGIN = 'https://api.anam.ai';
const tokenResponse = z.object({ sessionToken: z.string().min(1).max(8192) });
const sessionResponse = z.object({
  id: z.string(),
  clientLabel: z.string(),
  personaId: z.string(),
  apiKeyId: z.string(),
  organizationId: z.string(),
  endTime: z.string().nullable(),
  exitStatus: z.string().nullable(),
});
const searchResponse = z.array(z.object({ documentId: z.string(), content: z.string() })).max(20);

async function requestAnam(
  config: AvatarConfig,
  attempt: AvatarAttempt,
  path: string,
  signal: AbortSignal,
  body?: object,
) {
  const request = new Request(new URL(path, ANAM_ORIGIN), {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal,
    redirect: 'error',
    cache: 'no-store',
  });

  return config.mode === 'substitute' ? respondAsAnam(request, attempt) : fetch(request);
}

export async function mintAvatarToken(config: AvatarConfig, attempt: AvatarAttempt, signal: AbortSignal) {
  const response = await requestAnam(config, attempt, '/v1/auth/session-token', signal, {
    personaConfig: { personaId: attempt.personaId },
    clientLabel: attempt.label,
    expiresInSeconds: SESSION_TOKEN_LIFETIME_SECONDS,
    maxSessions: 1,
    sessionOptions: { dataRetention: { recording: false, transcripts: false } },
  });

  if (!response.ok) return { ok: false as const, capacity: response.status === 429 };
  const token = tokenResponse.safeParse(await response.json());
  return token.success
    ? { ok: true as const, sessionToken: token.data.sessionToken }
    : { ok: false as const, capacity: false };
}

export async function verifyAvatarSession(
  config: AvatarConfig,
  attempt: AvatarAttempt,
  sessionId: string,
  signal: AbortSignal,
) {
  if (!UUID_PATTERN.test(sessionId)) return null;
  const response = await requestAnam(config, attempt, `/v1/sessions/${sessionId}`, signal);
  if (!response.ok) return null;
  const parsed = sessionResponse.safeParse(await response.json());
  if (!parsed.success) return null;
  const session = parsed.data;

  if (session.id !== sessionId || session.clientLabel !== attempt.label ||
    session.personaId !== attempt.personaId || session.apiKeyId !== attempt.apiKeyId ||
    session.organizationId !== attempt.organizationId) {
    return null;
  }
  return session;
}

export async function findInitialResource(
  config: AvatarConfig,
  attempt: AvatarAttempt,
  sessionId: string,
  query: string,
  candidateResourceIds: string[],
  signal: AbortSignal,
) {
  if (!candidateResourceIds.includes(initialResource.id)) return null;
  if (attempt.closing || attempt.resourceSearches >= 12) return null;
  attempt.resourceSearches += 1;

  const session = await verifyAvatarSession(config, attempt, sessionId, signal);
  if (!session || session.endTime || session.exitStatus || attempt.closing) return null;
  attempt.verifiedSessionId = session.id;

  const response = await requestAnam(config, attempt, `/v1/knowledge/groups/${attempt.knowledgeGroupId}/search`, signal, {
    query,
    limit: 3,
  });
  if (!response.ok || attempt.closing || Date.now() >= attempt.expiresAt) return null;
  const parsed = searchResponse.safeParse(await response.json());
  const hasApprovedPassage = parsed.success && parsed.data.some((result) =>
    result.documentId === attempt.documentId && result.content.includes(initialResource.facts),
  );
  return hasApprovedPassage && isInitialResourceQuery(query) && !attempt.closing && !signal.aborted
    ? initialResource.facts
    : null;
}
