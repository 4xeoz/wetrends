import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const origin = 'http://127.0.0.1:4521';
const endpoint = `${origin}/api/homepage-avatar/session/`;
const apiKey = 'synthetic-only-api-key';
const apiKeyId = 'b0000000-0000-4000-8000-000000000001';
const personaId = 'b0000000-0000-4000-8000-000000000002';
const documentId = 'b0000000-0000-4000-8000-000000000003';
const organizationId = 'voice-start-fixture-org';
const caseName = process.argv[2];

async function liveRoute(overrides = {}) {
  const environment = {
    HOMEPAGE_AVATAR_ENABLED: 'true',
    HOMEPAGE_AVATAR_MODE: 'live',
    HOMEPAGE_AVATAR_LIVE_GATE: 'approved',
    HOMEPAGE_AVATAR_ORIGIN: origin,
    HOMEPAGE_AVATAR_ANAM_KEY_ID: apiKeyId,
    HOMEPAGE_AVATAR_ANAM_PERSONA_ID: personaId,
    HOMEPAGE_AVATAR_ANAM_ORGANIZATION_ID: organizationId,
    HOMEPAGE_AVATAR_ANAM_KNOWLEDGE_GROUP_ID: 'voice-start-fixture-group',
    ANAM_API_KEY: apiKey,
    ...overrides,
  };
  for (const [key, value] of Object.entries(environment)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const diagnostics = [];
  console.error = (...messages) => diagnostics.push(messages.join(' '));

  const mints = [];
  const mintStatuses = [];
  const providerErrors = [];
  const sessions = new Map();
  globalThis.fetch = async (request) => {
    try {
      const url = new URL(request.url);
      assert.equal(url.origin, 'https://api.anam.ai');
      assert.equal(request.headers.get('authorization'), `Bearer ${apiKey}`);
      if (request.method === 'POST' && url.pathname === '/v1/auth/session-token') {
        const body = await request.json();
        mints.push(body);
        assert.deepEqual(body.personaConfig, { personaId });
        assert.match(body.clientLabel, /^wetrends-homepage-[a-f0-9-]{36}$/);
        assert.equal(body.maxSessions, 1);
        assert.equal(body.expiresInSeconds, 120);
        assert.deepEqual(body.sessionOptions, { dataRetention: { recording: false, transcripts: false } });
        const status = mintStatuses.shift() ?? 200;
        if (status !== 200) return Response.json({}, { status });
        const id = randomUUID();
        sessions.set(id, {
          id, clientLabel: body.clientLabel, personaId, apiKeyId, organizationId,
          endTime: null, exitStatus: null,
        });
        return Response.json({ sessionToken: `synthetic-only.${id}` });
      }
      const session = sessions.get(url.pathname.split('/').at(-1));
      assert.ok(request.method === 'GET' && url.pathname.startsWith('/v1/sessions/') && session,
        `Unexpected provider request: ${request.method} ${url.pathname}`);
      return Response.json(session);
    } catch (error) {
      providerErrors.push(error);
      throw error;
    }
  };

  // Match Next.js's extensionless imports, path aliases and server-only marker.
  const loader = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith('@/')) specifier = new URL(`../${specifier.slice(2)}`, import.meta.url).href;
      if (specifier === 'server-only') specifier = 'next/dist/compiled/server-only/empty.js';
      if (specifier === 'next/server') specifier = 'next/server.js';
      if (context.parentURL?.endsWith('.ts') && /^(\.|file:)/.test(specifier) && !extname(specifier)) {
        specifier += '.ts';
      }
      const resolution = nextResolve(specifier, context);
      return resolution.url.endsWith('.ts') ? { ...resolution, format: 'module-typescript' } : resolution;
    },
  });
  const { approvedSources } = await import('../lib/homepage-avatar/approved-sources.ts');
  const source = approvedSources.find(({ id }) => id === 'service:web-design');
  process.env.HOMEPAGE_AVATAR_ANAM_SOURCE_BINDINGS ??= JSON.stringify([
    { sourceId: source.id, sourceRevision: source.revision, documentId },
  ]);
  const { NextRequest } = await import('next/server.js');
  const { POST, DELETE } = await import('../app/api/homepage-avatar/session/route.ts');
  loader.deregister();

  function request(method, { headers, body } = {}) {
    return new NextRequest(endpoint, {
      method,
      headers: { host: new URL(origin).host, origin, 'sec-fetch-site': 'same-origin', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function start() {
    const response = await POST(request('POST'));
    assert.equal(response.status, 200, 'Expected the Voice session start to succeed');
    assert.match(response.headers.get('cache-control'), /no-store/);
    const { attemptId, sessionToken, expiresInSeconds, mode } = await response.json();
    assert.equal(mode, 'live');
    assert.equal(expiresInSeconds, 120);
    const sessionId = sessionToken.replace(/^synthetic-only\./, '');
    assert.equal(sessions.get(sessionId)?.clientLabel, `wetrends-homepage-${attemptId}`);
    const cookie = response.headers.get('set-cookie');
    assert.match(cookie ?? '', new RegExp(`^wetrends-avatar-${attemptId}=`));
    assert.match(cookie, /HttpOnly/i);
    return { attemptId, sessionId, cookie: cookie.split(';')[0] };
  }

  async function hangUp({ attemptId, sessionId, cookie }) {
    const body = { attemptId, sessionId };
    const unauthenticated = await DELETE(request('DELETE', { body }));
    assert.equal(unauthenticated.status, 404);
    Object.assign(sessions.get(sessionId), { endTime: '2026-12-05T12:00:00Z', exitStatus: 'CLOSED_BY_ENGINE' });
    const response = await DELETE(request('DELETE', { headers: { cookie }, body }));
    assert.equal(response.status, 202);
    assert.deepEqual(await response.json(), {
      status: 'terminal', sessionId, endTime: '2026-12-05T12:00:00Z', exitStatus: 'CLOSED_BY_ENGINE',
    });
  }

  return { POST, request, start, hangUp, mints, mintStatuses, providerErrors, diagnostics };
}

async function startsAfterHangUp(overrides) {
  const fixture = await liveRoute(overrides);
  const attemptIds = new Set();
  for (let index = 0; index < 6; index++) {
    const attempt = await fixture.start();
    attemptIds.add(attempt.attemptId);
    await fixture.hangUp(attempt);
  }
  assert.equal(attemptIds.size, 6);
  assert.equal(fixture.mints.length, 6);
  assert.deepEqual(fixture.providerErrors, []);
}

async function expectRejected(fixture, status, headers, error = 'unavailable') {
  const response = await fixture.POST(fixture.request('POST', { headers }));
  assert.equal(response.status, status);
  assert.deepEqual(await response.json(), { error });
  assert.equal(response.headers.get('set-cookie'), null);
  assert.deepEqual(fixture.providerErrors, []);
}

const cases = {
  'six sequential Voice session starts with the limit flag unset': () => startsAfterHangUp(),
  'an explicit false ignores the configured voice start count': () => startsAfterHangUp({
    HOMEPAGE_AVATAR_VOICE_START_LIMIT_ENABLED: 'false',
    HOMEPAGE_AVATAR_VOICE_START_LIMIT_COUNT: '2',
  }),
  'a configured provider still requires the exact request source': async () => {
    const fixture = await liveRoute();
    await expectRejected(fixture, 403, { host: 'localhost:4521' });
    await expectRejected(fixture, 403, { 'x-forwarded-host': 'localhost:4521' });
    await expectRejected(fixture, 403, { origin: 'https://foreign.example' });
    await expectRejected(fixture, 403, { 'sec-fetch-site': 'cross-site' });
    assert.equal(fixture.mints.length, 0);
    await fixture.hangUp(await fixture.start());
    assert.equal(fixture.mints.length, 1);
  },
  'Anam capacity maps to HTTP 429 and the next start may succeed': async () => {
    const fixture = await liveRoute();
    fixture.mintStatuses.push(429);
    await expectRejected(fixture, 429, undefined, 'capacity');
    assert.equal(fixture.mints.length, 1);
    await fixture.hangUp(await fixture.start());
    assert.equal(fixture.mints.length, 2);
  },
  'the existing local capacity guard rejects the 31st unexpired attempt': async () => {
    const fixture = await liveRoute();
    for (let index = 0; index < 30; index++) await fixture.start();
    await expectRejected(fixture, 429, undefined, 'capacity');
    assert.equal(fixture.mints.length, 30);
  },
};

const unavailableConfigurations = [
  ['release off', { HOMEPAGE_AVATAR_ENABLED: 'false' }],
  ['missing live mode', { HOMEPAGE_AVATAR_MODE: undefined }],
  ['missing approval', { HOMEPAGE_AVATAR_LIVE_GATE: undefined }],
  ['non-loopback origin', { HOMEPAGE_AVATAR_ORIGIN: 'https://preview.example' }],
  ['missing server credential', { ANAM_API_KEY: undefined }],
  ['invalid key id', { HOMEPAGE_AVATAR_ANAM_KEY_ID: 'invalid-id' }],
  ['invalid Persona', { HOMEPAGE_AVATAR_ANAM_PERSONA_ID: 'invalid-id' }],
  ['invalid organisation', { HOMEPAGE_AVATAR_ANAM_ORGANIZATION_ID: 'invalid id' }],
  ['invalid Knowledge Group', { HOMEPAGE_AVATAR_ANAM_KNOWLEDGE_GROUP_ID: 'invalid id' }],
  ['empty active corpus', { HOMEPAGE_AVATAR_ANAM_SOURCE_BINDINGS: '[]' }],
  ['legacy single-attempt approval', { HOMEPAGE_AVATAR_LIVE_GATE: 'approved-single-attempt' }, /LIVE_GATE=approved.*migrat/i],
  ['legacy five-attempt approval', { HOMEPAGE_AVATAR_LIVE_GATE: 'approved-five-attempts' }, /LIVE_GATE=approved.*migrat/i],
  ['malformed limit flag', { HOMEPAGE_AVATAR_VOICE_START_LIMIT_ENABLED: 'invalid-fixture-value' }, /VOICE_START_LIMIT_ENABLED.*true.*false/i],
  ['empty limit flag', { HOMEPAGE_AVATAR_VOICE_START_LIMIT_ENABLED: '' }, /VOICE_START_LIMIT_ENABLED.*true.*false/i],
  ['limit enforcement pending', { HOMEPAGE_AVATAR_VOICE_START_LIMIT_ENABLED: 'true' }, /VOICE_START_LIMIT_ENABLED.*not supported/i],
];

for (const [name, overrides, diagnostic] of unavailableConfigurations) {
  cases[`rejects ${name} before minting`] = async () => {
    const fixture = await liveRoute(overrides);
    await expectRejected(fixture, 503);
    assert.equal(fixture.mints.length, 0);
    if (diagnostic) {
      assert.equal(fixture.diagnostics.length, 1);
      assert.match(fixture.diagnostics[0], diagnostic);
      assert.doesNotMatch(fixture.diagnostics[0], /synthetic-only-api-key|invalid-fixture-value/);
    }
  };
}

if (caseName === undefined) {
  for (const name of Object.keys(cases)) {
    test(name, () => {
      // Never forward local env files, account settings or credentials to the child.
      const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), name], {
        env: {}, encoding: 'utf8', timeout: 20_000,
      });
      assert.ifError(child.error);
      assert.equal(child.status, 0, child.stderr || child.stdout);
    });
  }
} else {
  await cases[caseName]();
}
