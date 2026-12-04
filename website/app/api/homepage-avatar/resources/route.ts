import { z } from 'zod';
import { EVENT_ID_PATTERN, UUID_PATTERN } from '@/lib/homepage-avatar/contract';
import { getAvatarAttempt } from '@/lib/homepage-avatar/server-attempts';
import { acceptsAvatarRequest, avatarResponse, getAvatarConfig } from '@/lib/homepage-avatar/server-config';
import { findPublicResource } from '@/lib/homepage-avatar/server-provider';

export const runtime = 'nodejs';

const resourceRequest = z.object({
  attemptId: z.string().regex(UUID_PATTERN),
  sessionId: z.string().regex(UUID_PATTERN),
  toolCallId: z.string().regex(EVENT_ID_PATTERN),
  correlationId: z.string().regex(EVENT_ID_PATTERN).refine((id) => id !== 'unknown'),
  query: z.string().trim().min(1).max(240),
  candidateResourceIds: z.array(z.string().regex(EVENT_ID_PATTERN)).max(6),
}).strict();

export async function POST(request: Request) {
  const config = getAvatarConfig();
  if (!config || !acceptsAvatarRequest(request, config)) return avatarResponse({ error: 'unavailable' }, 403);
  const body = resourceRequest.safeParse(await request.json().catch(() => null));
  if (!body.success) return avatarResponse({ error: 'invalid-request' }, 400);
  const { attemptId, sessionId, toolCallId, correlationId, query, candidateResourceIds } = body.data;
  const attempt = getAvatarAttempt(attemptId, config);
  if (!attempt || attempt.closing) return avatarResponse({ error: 'unavailable' }, 404);

  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(6000)]);
    const result = await findPublicResource(config, attempt, sessionId, query, candidateResourceIds, signal);
    const currentConfig = getAvatarConfig();
    if (!result || signal.aborted || !currentConfig || getAvatarAttempt(attemptId, currentConfig) !== attempt ||
      attempt.closing) return avatarResponse({ facts: null, cards: [] });
    return avatarResponse({ ...result, sessionId, toolCallId, correlationId });
  } catch {
    return avatarResponse({ facts: null, cards: [] });
  }
}
