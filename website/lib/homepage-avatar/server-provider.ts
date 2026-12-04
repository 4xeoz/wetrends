import 'server-only';

import { z } from 'zod';
import { AVATAR_DESTINATION_PATH, SESSION_TOKEN_LIFETIME_SECONDS, UUID_PATTERN, type AvatarPreview, type ResourceResolution } from './contract';
import type { AvatarAttempt } from './server-attempts';
import type { AvatarConfig, AvatarProviderConfig } from './server-config';
import { asksForServicesOverview } from './question-scope';
import { respondAsAnam } from './server-substitute';
import type { PublicSource } from './source-projection';

const ANAM_ORIGIN = 'https://api.anam.ai';
const ANAM_MEDIA_ORIGIN = 'https://anam-prod.3b4e2c62766b488dfadbba0f05120797.r2.cloudflarestorage.com';
const personaWidgetResponse = z.object({
  persona: z.object({
    avatarImageUrl: z.string().nullish(),
    avatarVideoUrl: z.string().nullish(),
  }),
});
const tokenResponse = z.object({ sessionToken: z.string().min(1).max(8192) });
export const avatarSessionIdentity = z.object({
  id: z.string().regex(UUID_PATTERN),
  clientLabel: z.string().nullable(),
  personaId: z.string().nullable(),
  apiKeyId: z.string().nullable(),
  organizationId: z.string().nullable(),
});
const sessionResponse = avatarSessionIdentity.extend({
  endTime: z.string().nullable(),
  exitStatus: z.string().nullable(),
});
const searchHit = z.object({
  documentId: z.string().regex(UUID_PATTERN),
  content: z.string(),
});
const KNOWLEDGE_SEARCH_HIT_LIMIT = 9;
const SERVICES_OVERVIEW_SEARCH_HIT_LIMIT = 20;
const searchResponse = z.array(z.unknown()).max(SERVICES_OVERVIEW_SEARCH_HIT_LIMIT);
const MAX_RESOLVED_SOURCES = 3;
const MIN_SUBSTANTIVE_PASSAGE_LENGTH = 24;

function normalizePassage(text: string) {
  return text.replace(/\s+/g, ' ').trim();
}

export async function requestAnam(
  config: AvatarProviderConfig,
  attempt: AvatarAttempt | null,
  path: string,
  signal: AbortSignal,
  body?: object,
  method: 'GET' | 'POST' = body ? 'POST' : 'GET',
) {
  const request = new Request(new URL(path, ANAM_ORIGIN), {
    method,
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal,
    redirect: 'error',
    cache: 'no-store',
  });

  return config.mode === 'substitute' ? respondAsAnam(request, attempt, config.origin) : fetch(request);
}

function avatarAssetUrl(value: string | null | undefined, config: AvatarProviderConfig) {
  if (!value || !URL.canParse(value)) return undefined;
  const url = new URL(value);
  if (url.username || url.password) return undefined;
  if (config.mode === 'substitute') return url.origin === config.origin.origin ? url.href : undefined;
  if (url.protocol !== 'https:' || url.port) return undefined;
  if (url.hostname.endsWith('.anam.ai') || url.origin === ANAM_MEDIA_ORIGIN) return url.href;
}

export async function readAvatarPreview(
  config: AvatarProviderConfig,
  signal: AbortSignal,
): Promise<AvatarPreview | undefined> {
  try {
    const response = await requestAnam(config, null, `/v1/personas/${config.personaId}/widget`, signal);
    if (!response.ok) return;
    const result = personaWidgetResponse.safeParse(await response.json());
    if (!result.success) return;
    const imageUrl = avatarAssetUrl(result.data.persona.avatarImageUrl, config);
    if (imageUrl) return { imageUrl, videoUrl: avatarAssetUrl(result.data.persona.avatarVideoUrl, config) };
  } catch {
    // Standby media can be temporarily unavailable independently of the Voice session.
  }
}

export function matchesAvatarAttempt(session: z.infer<typeof avatarSessionIdentity>, attempt: AvatarAttempt) {
  return session.clientLabel === attempt.label && session.personaId === attempt.personaId &&
    session.apiKeyId === attempt.apiKeyId && session.organizationId === attempt.organizationId;
}

export async function mintAvatarToken(config: AvatarProviderConfig, attempt: AvatarAttempt, signal: AbortSignal) {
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
  config: AvatarProviderConfig,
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

  return session.id === sessionId && matchesAvatarAttempt(session, attempt) ? session : null;
}

export async function findPublicResource(
  config: AvatarConfig,
  attempt: AvatarAttempt,
  sessionId: string,
  query: string,
  candidateResourceIds: string[],
  signal: AbortSignal,
  isCurrent: () => boolean,
): Promise<ResourceResolution | null> {
  if (!isCurrent() || attempt.resourceSearches >= 12 ||
    (attempt.verifiedSessionId && attempt.verifiedSessionId !== sessionId)) return null;
  attempt.resourceSearches += 1;

  const session = await verifyAvatarSession(config, attempt, sessionId, signal);
  if (!isCurrent() || !session || session.endTime !== null || session.exitStatus !== null ||
    (attempt.verifiedSessionId && attempt.verifiedSessionId !== session.id)) return null;
  attempt.verifiedSessionId = session.id;

  const servicesOverview = asksForServicesOverview(query);
  const limit = servicesOverview ? SERVICES_OVERVIEW_SEARCH_HIT_LIMIT : KNOWLEDGE_SEARCH_HIT_LIMIT;
  const response = await requestAnam(config, attempt, `/v1/knowledge/groups/${attempt.knowledgeGroupId}/search`, signal, {
    query,
    limit,
  });
  if (!isCurrent() || !response.ok) return null;
  const parsed = searchResponse.safeParse(await response.json());
  if (!isCurrent() || !parsed.success || signal.aborted) return null;

  const passagesBySource = new Map<PublicSource, Set<string>>();
  for (const hit of parsed.data.slice(0, limit)) {
    const candidate = searchHit.safeParse(hit);
    if (!candidate.success) continue;
    const source = config.corpus.sourcesByDocument.get(candidate.data.documentId.toLowerCase());
    if (!source) continue;
    const retrieved = normalizePassage(candidate.data.content);
    const passages = passagesBySource.get(source) ?? new Set<string>();
    for (const passage of source.factPassages) {
      const approved = normalizePassage(passage);
      if (approved.length >= MIN_SUBSTANTIVE_PASSAGE_LENGTH && retrieved.includes(approved)) passages.add(passage);
    }
    if (passages.size > 0) passagesBySource.set(source, passages);
  }

  const candidates = new Set(candidateResourceIds);
  const sourcesWithCards = [];
  const sourcesWithoutCards = [];
  for (const [source, passages] of passagesBySource) {
    let facts: string;
    if (servicesOverview) {
      const isService = source.id.startsWith('service:') || source.id === 'public:events' || source.id === 'public:photoshoots';
      const [overview] = source.factPassages;
      if (!isService || !passages.has(overview) || !source.card) continue;
      facts = `${source.card.title}: ${overview}`;
    } else {
      facts = source.factPassages.filter((passage) => passages.has(passage)).join('\n\n');
      if (!facts || !source.matchesQuery(query, facts)) continue;
    }
    const params = new URLSearchParams({ attemptId: attempt.id, sourceId: source.id, sourceRevision: source.revision });
    const card = candidates.has(source.id) && source.card
      ? { ...source.card, href: `${AVATAR_DESTINATION_PATH}?${params}` }
      : undefined;
    const result = {
      facts,
      card,
      evidence: { sourceId: source.id, sourceRevision: source.revision },
    };
    if (card) sourcesWithCards.push(result);
    else sourcesWithoutCards.push(result);
  }

  const ranked = sourcesWithCards.concat(sourcesWithoutCards);
  const resolved = servicesOverview ? ranked : ranked.slice(0, MAX_RESOLVED_SOURCES);
  if (resolved.length === 0) return null;

  const currentSession = await verifyAvatarSession(config, attempt, sessionId, signal);
  if (!isCurrent() || !currentSession || currentSession.endTime !== null || currentSession.exitStatus !== null ||
    signal.aborted) return null;

  return {
    facts: resolved.map(({ facts }) => facts).join('\n\n'),
    cards: sourcesWithCards.slice(0, MAX_RESOLVED_SOURCES).flatMap(({ card }) => card ? [card] : []),
    evidence: resolved.map(({ evidence }) => evidence),
  };
}
