import { z } from 'zod';
import type { NextRequest } from 'next/server';
import { EVENT_ID_PATTERN, MAX_RESOURCE_CANDIDATES, MAX_RESOURCE_QUERY_LENGTH, UUID_PATTERN } from '@/lib/homepage-avatar/contract';
import { currentAvatarConfig, getAvatarAttempt } from '@/lib/homepage-avatar/server-attempts';
import { acceptsAvatarRequest, avatarResponse, getAvatarProviderConfig } from '@/lib/homepage-avatar/server-config';
import { findPublicResource } from '@/lib/homepage-avatar/server-provider';

export const runtime = 'nodejs';

const resourceRequest = z.object({
  attemptId: z.string().regex(UUID_PATTERN),
  sessionId: z.string().regex(UUID_PATTERN),
  toolCallId: z.string().regex(EVENT_ID_PATTERN),
  correlationId: z.string().regex(EVENT_ID_PATTERN).refine((id) => id !== 'unknown'),
  query: z.string().trim().min(1).max(MAX_RESOURCE_QUERY_LENGTH),
  candidateResourceIds: z.array(z.string().regex(EVENT_ID_PATTERN)).max(MAX_RESOURCE_CANDIDATES),
}).strict();

export async function POST(request: NextRequest) {
  const provider = getAvatarProviderConfig();
  if (!provider || !acceptsAvatarRequest(request, provider)) return avatarResponse({ error: 'unavailable' }, 403);
  const body = resourceRequest.safeParse(await request.json().catch(() => null));
  if (!body.success) return avatarResponse({ error: 'invalid-request' }, 400);
  const { attemptId, sessionId, toolCallId, correlationId, query, candidateResourceIds } = body.data;
  const attempt = getAvatarAttempt(request, attemptId, provider);
  if (!attempt) return avatarResponse({ error: 'unavailable' }, 404);
  const config = currentAvatarConfig(attempt, provider);
  if (!config) return avatarResponse({ facts: null, cards: [] }, attempt.corpusChanged ? 409 : 404);

  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(6000)]);
    const isCurrent = () => Boolean(currentAvatarConfig(attempt, provider));
    const result = await findPublicResource(config, attempt, sessionId, query, candidateResourceIds, signal, isCurrent);
    if (!isCurrent() || !result || signal.aborted) {
      return avatarResponse({ facts: null, cards: [] }, attempt.corpusChanged ? 409 : 200);
    }
    return avatarResponse({ ...result, sessionId, toolCallId, correlationId });
  } catch {
    currentAvatarConfig(attempt, provider);
    return avatarResponse({ facts: null, cards: [] }, attempt.corpusChanged ? 409 : 200);
  }
}
