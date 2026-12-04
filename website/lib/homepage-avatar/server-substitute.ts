import 'server-only';

import { isDeepStrictEqual } from 'node:util';
import { nopecaSource } from './case-sources';
import { initialResource } from './initial-resource';
import type { ActiveSourceBinding } from './active-corpus';
import type { AvatarAttempt } from './server-attempts';

const WEB_DESIGN_DOCUMENT_ID = 'aaaaaaaa-0000-4000-8000-000000000005';
const NOPECA_DOCUMENT_ID = 'aaaaaaaa-0000-4000-8000-000000000006';
const endedDuringSearch = new WeakSet<AvatarAttempt>();

export function substituteSourceBindings(): ActiveSourceBinding[] {
  return [
    { sourceId: initialResource.id, documentId: WEB_DESIGN_DOCUMENT_ID, sourceRevision: initialResource.revision },
    ...(nopecaSource ? [{
      sourceId: nopecaSource.id,
      documentId: NOPECA_DOCUMENT_ID,
      sourceRevision: nopecaSource.revision,
    }] : []),
  ];
}

export async function respondAsAnam(request: Request, attempt: AvatarAttempt) {
  if (request.headers.get('authorization') !== 'Bearer substitute-only-authorization') {
    return Response.json({}, { status: 401 });
  }

  const { pathname } = new URL(request.url);
  const clipboardFixture = process.env.HOMEPAGE_AVATAR_SUBSTITUTE_SCENARIO === 'clipboard';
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
      endTime: endedDuringSearch.has(attempt) ? '2026-12-04T00:00:00Z' : null,
      exitStatus: endedDuringSearch.has(attempt) ? 'CLOSED_BY_ENGINE' : null,
    });
  }

  if (pathname === '/v1/knowledge/groups/aaaaaaaa-0000-4000-8000-000000000004/search' && request.method === 'POST') {
    const { query, limit } = await request.json();
    if (typeof query !== 'string' || limit !== 9) return Response.json({}, { status: 400 });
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
      if (clipboardFixture && /\bbefore this session ends\b/i.test(query)) endedDuringSearch.add(attempt);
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
