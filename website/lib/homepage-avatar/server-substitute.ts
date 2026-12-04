import 'server-only';

import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { approvedSources } from './approved-sources';
import type { ActiveSourceBinding } from './active-corpus';
import type { AvatarAttempt } from './server-attempts';
import { getSubstituteSearchFixtures } from './substitute-search-fixtures';

const SUBSTITUTE_ID_PREFIX = 'aaaaaaaa-0000-4000-8000-';

function substituteDocumentId(sourceId: string) {
  const suffix = createHash('sha256').update(sourceId).digest('hex').slice(0, 12);
  return `${SUBSTITUTE_ID_PREFIX}${suffix}`;
}

export function isSubstituteId(id: string) {
  return id.toLowerCase().startsWith(SUBSTITUTE_ID_PREFIX);
}

export function substituteSourceBindings(): ActiveSourceBinding[] {
  return approvedSources.map(({ id, revision }) => ({
    sourceId: id,
    documentId: substituteDocumentId(id),
    sourceRevision: revision,
  }));
}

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
    const results = getSubstituteSearchFixtures(query).slice(0, limit).flatMap(({ sourceId, passage }) => {
      const source = approvedSources.find(({ id }) => id === sourceId);
      const content = source?.factPassages.filter((fact) => passage.test(fact)).join('\n\n');
      return content ? [{ documentId: substituteDocumentId(sourceId), content }] : [];
    });
    return Response.json(results);
  }

  return Response.json({}, { status: 404 });
}
