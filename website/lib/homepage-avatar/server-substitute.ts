import 'server-only';

import { isDeepStrictEqual } from 'node:util';
import { approvedSources } from './approved-sources';
import type { AvatarAttempt } from './server-attempts';
import { SUBSTITUTE_KNOWLEDGE_GROUP_ID, substituteDocumentId } from './substitute-bindings';
import { getSubstituteSearchFixtures } from './substitute-search-fixtures';

type SessionFixture = { stopTime?: string; readsAfterStop: number };
const observedSessions = new WeakMap<AvatarAttempt, SessionFixture>();
const listReads = new WeakMap<AvatarAttempt, number>();

export async function respondAsAnam(request: Request, attempt: AvatarAttempt | null, origin: URL) {
  if (request.headers.get('authorization') !== 'Bearer substitute-only-authorization') {
    return Response.json({}, { status: 401 });
  }

  const { pathname, searchParams } = new URL(request.url);
  if (pathname === '/v1/personas/aaaaaaaa-0000-4000-8000-000000000003/widget' && request.method === 'GET') {
    return Response.json({
      widgetConfig: {},
      persona: {
        avatarImageUrl: new URL('/images/homepage-avatar-guide.webp', origin).href,
        avatarVideoUrl: new URL('/videos/website-preview-wetrends.mp4?persona-preview=substitute', origin).href,
      },
    });
  }
  if (!attempt) return Response.json({}, { status: 404 });

  const listFixture = process.env.HOMEPAGE_AVATAR_SUBSTITUTE_CLOSE_FIXTURE;
  const clipboardFixture = process.env.HOMEPAGE_AVATAR_SUBSTITUTE_SCENARIO === 'clipboard';
  const providerId = listFixture === 'delayed-list' || listFixture === 'fuzzy-list'
    ? (attempt.id.startsWith('a') ? 'b' : 'a') + attempt.id.slice(1)
    : attempt.id;
  const identity = {
    id: providerId,
    clientLabel: attempt.label,
    personaId: 'aaaaaaaa-0000-4000-8000-000000000003',
    apiKeyId: 'aaaaaaaa-0000-4000-8000-000000000001',
    organizationId: 'aaaaaaaa-0000-4000-8000-000000000002',
  };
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

  if (pathname === '/v1/sessions' && request.method === 'GET') {
    if (searchParams.get('search') !== attempt.label || searchParams.get('apiKeyId') !== attempt.apiKeyId ||
      searchParams.get('personaId') !== attempt.personaId ||
      searchParams.get('from') !== new Date(attempt.createdAt).toISOString()) {
      return Response.json({}, { status: 400 });
    }
    const reads = (listReads.get(attempt) ?? 0) + 1;
    listReads.set(attempt, reads);
    const data = [];
    if (listFixture === 'delayed-list' && reads > 1) data.push(identity);
    if (listFixture === 'fuzzy-list') data.push({ ...identity, clientLabel: `other-${attempt.label}` });
    return Response.json({ data, meta: { total: data.length, next: null } });
  }

  if (pathname === `/v1/sessions/${providerId}` && request.method === 'GET') {
    let session = observedSessions.get(attempt);
    if (!session) {
      session = { readsAfterStop: 0 };
      observedSessions.set(attempt, session);
    }
    if (session.stopTime) session.readsAfterStop += 1;
    return Response.json({
      ...identity,
      endTime: session.readsAfterStop ? session.stopTime : null,
      exitStatus: session.readsAfterStop > 1 ? 'CLOSED_BY_ENGINE' : null,
    });
  }

  if (pathname === `/v1/sessions/${providerId}/stop` && request.method === 'POST') {
    const session = observedSessions.get(attempt);
    if (!session) return Response.json({}, { status: 409 });
    session.stopTime ??= new Date().toISOString();
    return Response.json({});
  }

  if (pathname === `/v1/knowledge/groups/${SUBSTITUTE_KNOWLEDGE_GROUP_ID}/search` && request.method === 'POST') {
    const { query, limit } = await request.json();
    if (typeof query !== 'string' || (limit !== 9 && limit !== 20)) return Response.json({}, { status: 400 });
    if (limit === 20 || /^What services do you offer\b/i.test(query)) {
      // A broad provider search can rank cases alongside services.
      return Response.json(approvedSources.slice().reverse().slice(0, limit).map((source) => ({
        documentId: substituteDocumentId(source.id),
        content: source.factPassages[0],
        score: 0.91,
        chunkIndex: 0,
      })));
    }
    const results = getSubstituteSearchFixtures(query).slice(0, limit).flatMap(({ sourceId, passage }, index) => {
      const source = approvedSources.find(({ id }) => id === sourceId);
      const content = source?.factPassages.filter((fact) => passage.test(fact)).join('\n\n');
      return content ? [{
        documentId: substituteDocumentId(sourceId),
        content,
        score: 0.91 - index * 0.025,
        chunkIndex: 0,
      }] : [];
    });

    if (/\bindividual headshots and a group photo\b/i.test(query)) {
      const unrelated = ['case:savana-lounge', 'service:brand-identity'].flatMap((sourceId) => {
        const source = approvedSources.find(({ id }) => id === sourceId);
        return source ? [{
          documentId: substituteDocumentId(sourceId),
          content: source.factPassages[0],
          score: 0.99,
          chunkIndex: 0,
        }] : [];
      });
      return Response.json([...unrelated, ...results].slice(0, limit));
    }

    const nopecaHit = results.find(({ documentId }) => documentId === substituteDocumentId('case:nopeca'));
    if (clipboardFixture && nopecaHit) {
      const session = observedSessions.get(attempt);
      if (session && /\bbefore this session ends\b/i.test(query)) {
        session.stopTime = new Date().toISOString();
        session.readsAfterStop = 1;
      }
      if (/\beducation clients\b/i.test(query)) {
        const remaining = results.filter(({ documentId }) => documentId !== nopecaHit.documentId);
        return Response.json([nopecaHit, { ...nopecaHit, chunkIndex: 1 }, ...remaining]);
      }
      if (/\beducation draft\b/i.test(query)) {
        return Response.json([{ ...nopecaHit, documentId: 'aaaaaaaa-0000-4000-8000-000000000099' }]);
      }
      if (/\bnew education results\b/i.test(query)) {
        return Response.json([{ ...nopecaHit, content: 'Nopeca doubled acceptance rates the first week after launch.' }]);
      }
      if (/\beducation team\b/i.test(query)) {
        return Response.json([
          { ...nopecaHit, documentId: 'malformed-document-id', score: 0.99 },
          { ...nopecaHit, documentId: 'aaaaaaaa-0000-4000-8000-000000000099', score: 0.96 },
          nopecaHit,
        ]);
      }
    }
    return Response.json(results);
  }

  return Response.json({}, { status: 404 });
}
