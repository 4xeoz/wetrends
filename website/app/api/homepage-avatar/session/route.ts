import { z } from 'zod';
import { SESSION_TOKEN_LIFETIME_SECONDS, UUID_PATTERN } from '@/lib/homepage-avatar/contract';
import { closeAvatarAttempt, getAvatarAttempt, reserveAvatarAttempt } from '@/lib/homepage-avatar/server-attempts';
import { acceptsAvatarRequest, avatarResponse, getAvatarConfig } from '@/lib/homepage-avatar/server-config';
import { mintAvatarToken } from '@/lib/homepage-avatar/server-provider';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const endRequest = z.object({
  attemptId: z.string().regex(UUID_PATTERN),
  sessionId: z.string().regex(UUID_PATTERN).optional(),
}).strict();

export function GET(request: Request) {
  const config = getAvatarConfig();
  return avatarResponse({ available: Boolean(config && acceptsAvatarRequest(request, config)) });
}

export async function POST(request: Request) {
  const config = getAvatarConfig();
  if (!config) return avatarResponse({ error: 'unavailable' }, 503);
  if (!acceptsAvatarRequest(request, config)) return avatarResponse({ error: 'unavailable' }, 403);
  const attempt = reserveAvatarAttempt(config);
  if (!attempt) return avatarResponse({ error: 'capacity' }, 429);

  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8000)]);
    const token = await mintAvatarToken(config, attempt, signal);
    if (token.ok && !signal.aborted) {
      return avatarResponse({
        attemptId: attempt.id,
        sessionToken: token.sessionToken,
        expiresInSeconds: SESSION_TOKEN_LIFETIME_SECONDS,
        mode: config.mode,
      });
    }
    if (!token.ok && token.capacity) {
      closeAvatarAttempt(attempt);
      return avatarResponse({ error: 'capacity' }, 429);
    }
  } catch {
    // SDK and provider payloads may contain sensitive session details.
  }

  closeAvatarAttempt(attempt);
  return avatarResponse({ error: 'unavailable' }, 503);
}

export async function DELETE(request: Request) {
  const config = getAvatarConfig();
  if (!config || !acceptsAvatarRequest(request, config)) return avatarResponse({ error: 'unavailable' }, 403);
  const body = endRequest.safeParse(await request.json().catch(() => null));
  if (!body.success) return avatarResponse({ error: 'invalid-request' }, 400);
  const attempt = getAvatarAttempt(body.data.attemptId, config);
  if (!attempt) return avatarResponse({ error: 'unavailable' }, 404);

  closeAvatarAttempt(attempt, body.data.sessionId);
  return avatarResponse({ status: 'closing' }, 202);
}
