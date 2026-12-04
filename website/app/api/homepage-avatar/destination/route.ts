import type { NextRequest } from 'next/server';
import { EVENT_ID_PATTERN, UUID_PATTERN } from '@/lib/homepage-avatar/contract';
import { currentAvatarConfig, getAvatarAttempt } from '@/lib/homepage-avatar/server-attempts';
import { acceptsAvatarRequest, getAvatarProviderConfig } from '@/lib/homepage-avatar/server-config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function redirectTo(pathname = '/#contact') {
  return new Response(null, {
    status: 303,
    headers: { 'Location': pathname, 'Cache-Control': 'private, no-store, max-age=0' },
  });
}

export function GET(request: NextRequest) {
  const provider = getAvatarProviderConfig();
  if (!provider || !acceptsAvatarRequest(request, provider, { allowDirectNavigation: true })) return redirectTo();

  const { searchParams } = request.nextUrl;
  const attemptId = searchParams.get('attemptId') ?? '';
  const sourceId = searchParams.get('sourceId') ?? '';
  const sourceRevision = searchParams.get('sourceRevision') ?? '';
  if (!UUID_PATTERN.test(attemptId) || !EVENT_ID_PATTERN.test(sourceId) || !/^[a-f0-9]{64}$/.test(sourceRevision)) {
    return redirectTo();
  }

  const attempt = getAvatarAttempt(request, attemptId, provider);
  const config = attempt?.verifiedSessionId && currentAvatarConfig(attempt, provider);
  if (!config) return redirectTo();
  const source = [...config.corpus.sourcesByDocument.values()].find(({ id, revision }) =>
    id === sourceId && revision === sourceRevision);
  if (!source?.card) return redirectTo();
  const destination = new URL(source.card.pathname, provider.origin);
  return redirectTo(destination.origin === provider.origin.origin ? destination.pathname : undefined);
}
