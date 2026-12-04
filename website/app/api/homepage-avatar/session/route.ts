import { z } from 'zod';
import type { NextRequest } from 'next/server';
import { avatarConnectionTimeoutMs, SESSION_TOKEN_LIFETIME_SECONDS, UUID_PATTERN } from '@/lib/homepage-avatar/contract';
import { closeAvatarAttempt, currentAvatarConfig, getAvatarAttempt, reserveAvatarAttempt, setAvatarAttemptCookie } from '@/lib/homepage-avatar/server-attempts';
import { acceptsAvatarRequest, avatarResponse, getAvatarConfig, getAvatarProviderConfig } from '@/lib/homepage-avatar/server-config';
import { mintAvatarToken, readAvatarPreview } from '@/lib/homepage-avatar/server-provider';
import { reconcileAvatarClose } from '@/lib/homepage-avatar/server-close';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const endRequest = z.object({
  attemptId: z.string().regex(UUID_PATTERN),
  sessionId: z.string().regex(UUID_PATTERN).optional(),
}).strict();

export async function GET(request: NextRequest) {
  const provider = getAvatarProviderConfig();
  if (!provider || !acceptsAvatarRequest(request, provider)) return avatarResponse({ available: false });
  const config = getAvatarConfig(provider);
  const attemptId = new URL(request.url).searchParams.get('attemptId');
  const attempt = attemptId && UUID_PATTERN.test(attemptId) ? getAvatarAttempt(request, attemptId, provider) : null;
  const current = attempt && currentAvatarConfig(attempt, provider, config);
  const preview = config && attemptId === null
    ? await readAvatarPreview(provider, AbortSignal.any([request.signal, AbortSignal.timeout(2000)]))
    : undefined;
  return avatarResponse({
    available: Boolean(config),
    ...(config && { connectionTimeoutMs: avatarConnectionTimeoutMs(process.env.HOMEPAGE_AVATAR_CONNECTION_TIMEOUT_MS) }),
    ...(attemptId && { attemptStatus: current ? 'current' : attempt?.corpusChanged ? 'changed' : 'unavailable' }),
    ...(preview && { preview }),
  });
}

export async function POST(request: Request) {
  const provider = getAvatarProviderConfig();
  if (!provider) return avatarResponse({ error: 'unavailable' }, 503);
  if (!acceptsAvatarRequest(request, provider)) return avatarResponse({ error: 'unavailable' }, 403);
  const config = getAvatarConfig(provider);
  if (!config) return avatarResponse({ error: 'unavailable' }, 503);
  const reservation = reserveAvatarAttempt(config);
  if (!reservation) return avatarResponse({ error: 'capacity' }, 429);
  const { attempt, browserProof } = reservation;

  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8000)]);
    const token = await mintAvatarToken(config, attempt, signal);
    if (!currentAvatarConfig(attempt, provider)) return avatarResponse({ error: 'corpus-changed' }, 409);
    if (token.ok && !signal.aborted) {
      const response = avatarResponse({
        attemptId: attempt.id,
        sessionToken: token.sessionToken,
        expiresInSeconds: SESSION_TOKEN_LIFETIME_SECONDS,
        mode: config.mode,
      });
      setAvatarAttemptCookie(response, attempt, browserProof, config.origin);
      return response;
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

export async function DELETE(request: NextRequest) {
  const provider = getAvatarProviderConfig();
  if (!provider || !acceptsAvatarRequest(request, provider)) return avatarResponse({ error: 'unavailable' }, 403);
  const body = endRequest.safeParse(await request.json().catch(() => null));
  if (!body.success) return avatarResponse({ error: 'invalid-request' }, 400);
  const attempt = getAvatarAttempt(request, body.data.attemptId, provider);
  if (!attempt) return avatarResponse({ error: 'unavailable' }, 404);

  closeAvatarAttempt(attempt);
  const result = await reconcileAvatarClose(provider, attempt, body.data.sessionId);
  return avatarResponse(result, 202);
}
