import 'server-only';

import { isDeepStrictEqual } from 'node:util';
import type { AvatarAttempt } from './server-attempts';

export async function respondAsAnam(request: Request, attempt: AvatarAttempt) {
  if (request.headers.get('authorization') !== 'Bearer substitute-only-authorization') {
    return Response.json({}, { status: 401 });
  }

  const { pathname } = new URL(request.url);
  if (pathname === '/v1/auth/session-token' && request.method === 'POST') {
    const body = await request.json();
    const expected = {
      personaConfig: { personaId: 'aaaaaaaa-0000-4000-8000-000000000003' },
      clientLabel: `wetrends-homepage-${attempt.id}`,
      expiresInSeconds: 120,
      maxSessions: 1,
      sessionOptions: { dataRetention: { recording: false, transcripts: false } },
    };
    if (!isDeepStrictEqual(body, expected)) return Response.json({}, { status: 400 });
    return Response.json({ sessionToken: `substitute-only.${attempt.id}` });
  }

  if (pathname === `/v1/sessions/${attempt.id}` && request.method === 'GET') {
    return Response.json({
      id: attempt.id,
      clientLabel: `wetrends-homepage-${attempt.id}`,
      personaId: 'aaaaaaaa-0000-4000-8000-000000000003',
      apiKeyId: 'aaaaaaaa-0000-4000-8000-000000000001',
      organizationId: 'aaaaaaaa-0000-4000-8000-000000000002',
      endTime: null,
      exitStatus: null,
    });
  }

  if (pathname === '/v1/knowledge/groups/aaaaaaaa-0000-4000-8000-000000000004/search' && request.method === 'POST') {
    const { query, limit } = await request.json();
    if (typeof query !== 'string' || limit !== 3) return Response.json({}, { status: 400 });
    return Response.json([{
      documentId: 'aaaaaaaa-0000-4000-8000-000000000005',
      content: 'Conversion-focused web design and development for London, Surrey and UK businesses, including custom websites, e-commerce and Next.js applications.',
    }]);
  }

  return Response.json({}, { status: 404 });
}
