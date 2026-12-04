import 'server-only';

import { isDeepStrictEqual } from 'node:util';
import { nopecaSource } from './case-sources';
import { eventAndPhotoshootSearchFixtures } from './event-and-photoshoot-search-fixtures';
import { eventAndPhotoshootSources } from './event-and-photoshoot-sources';
import { initialResource } from './initial-resource';
import type { ActiveSourceBinding } from './active-corpus';
import type { AvatarAttempt } from './server-attempts';

type SessionFixture = { stopTime?: string; readsAfterStop: number };
const observedSessions = new WeakMap<AvatarAttempt, SessionFixture>();
const listReads = new WeakMap<AvatarAttempt, number>();

const WEB_DESIGN_DOCUMENT_ID = 'aaaaaaaa-0000-4000-8000-000000000005';
const NOPECA_DOCUMENT_ID = 'aaaaaaaa-0000-4000-8000-000000000006';
const shootFixtures = eventAndPhotoshootSources.map((source, index) => ({
  source,
  documentId: `aaaaaaaa-0000-4000-8000-00000000000${index + 7}`,
}));

export function substituteSourceBindings(): ActiveSourceBinding[] {
  return [
    { sourceId: initialResource.id, documentId: WEB_DESIGN_DOCUMENT_ID, sourceRevision: initialResource.revision },
    ...(nopecaSource ? [{
      sourceId: nopecaSource.id,
      documentId: NOPECA_DOCUMENT_ID,
      sourceRevision: nopecaSource.revision,
    }] : []),
    ...shootFixtures.map(({ source, documentId }) => ({
      sourceId: source.id, documentId, sourceRevision: source.revision,
    })),
  ];
}

export async function respondAsAnam(request: Request, attempt: AvatarAttempt) {
  if (request.headers.get('authorization') !== 'Bearer substitute-only-authorization') {
    return Response.json({}, { status: 401 });
  }

  const { pathname, searchParams } = new URL(request.url);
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

  if (pathname === '/v1/knowledge/groups/aaaaaaaa-0000-4000-8000-000000000004/search' && request.method === 'POST') {
    const { query, limit } = await request.json();
    if (typeof query !== 'string' || limit !== 9) return Response.json({}, { status: 400 });
    const shoot = eventAndPhotoshootSearchFixtures.find((fixture) => fixture.query.test(query));
    if (shoot) {
      const binding = shootFixtures.find(({ source }) => source.id === shoot.sourceId);
      if (!binding) return Response.json([]);
      return Response.json([{
        documentId: binding.documentId,
        content: binding.source.factPassages.filter((passage) => shoot.passage.test(passage)).join('\n\n'),
      }]);
    }
    const webDesignHit = {
      documentId: WEB_DESIGN_DOCUMENT_ID,
      filename: 'service-web-design.md',
      content: 'Conversion-focused web design and development for London, Surrey and UK businesses, including custom websites, e-commerce and Next.js applications.',
      score: 0.87,
      chunkIndex: 0,
      metadata: {},
    };
    if (/\b(education|educational|nopeca|schools?|universit(?:y|ies)|admissions?)\b/i.test(query)) {
      // Semantic search can rank a broad education case for a narrower unsupported query.
      const nopecaHit = {
        documentId: NOPECA_DOCUMENT_ID,
        filename: 'case-nopeca.md',
        content: [
          'Nopeca is a published WeTrends case study in Education. The service was Web Design.',
          "WeTrends redesigned and built Nopeca's digital presence around a clear objective: help parents understand the offer, find relevant information and take the next step with confidence.",
        ].join('\n'),
        score: 0.91,
        chunkIndex: 0,
        metadata: {},
      };
      const session = observedSessions.get(attempt);
      if (clipboardFixture && session && /\bbefore this session ends\b/i.test(query)) {
        session.stopTime = new Date().toISOString();
        session.readsAfterStop = 1;
      }
      if (clipboardFixture && /\beducation clients\b/i.test(query)) {
        return Response.json([nopecaHit, { ...nopecaHit, chunkIndex: 1 }, webDesignHit]);
      }
      if (clipboardFixture && /\beducation draft\b/i.test(query)) {
        return Response.json([{ ...nopecaHit, documentId: 'aaaaaaaa-0000-4000-8000-000000000099' }]);
      }
      if (clipboardFixture && /\bnew education results\b/i.test(query)) {
        return Response.json([{ ...nopecaHit, content: 'Nopeca doubled acceptance rates the first week after launch.' }]);
      }
      if (clipboardFixture && /\beducation team\b/i.test(query)) {
        return Response.json([
          { ...nopecaHit, documentId: 'malformed-document-id', score: 0.99 },
          { ...nopecaHit, documentId: 'aaaaaaaa-0000-4000-8000-000000000099', score: 0.96 },
          nopecaHit,
        ]);
      }
      return Response.json([nopecaHit]);
    }
    return Response.json([webDesignHit]);
  }

  return Response.json({}, { status: 404 });
}
