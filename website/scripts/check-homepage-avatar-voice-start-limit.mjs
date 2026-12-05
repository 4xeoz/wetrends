import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const origin = 'http://127.0.0.1:4521';
const avatarApi = `${origin}/api/homepage-avatar`;
const endpoint = `${avatarApi}/session/`;
const apiKey = 'synthetic-only-api-key';
const apiKeyId = 'b0000000-0000-4000-8000-000000000001';
const personaId = 'b0000000-0000-4000-8000-000000000002';
const documentId = 'b0000000-0000-4000-8000-000000000003';
const organizationId = 'voice-start-fixture-org';
const knowledgeGroupId = 'voice-start-fixture-group';
const twoStartCase = 'two Voice session starts exhaust a two-start limit';
const caseName = process.argv[2];

async function liveRoute(overrides = {}, { afterStartup } = {}) {
  const environment = {
    HOMEPAGE_AVATAR_ENABLED: 'true',
    HOMEPAGE_AVATAR_MODE: 'live',
    HOMEPAGE_AVATAR_LIVE_GATE: 'approved',
    HOMEPAGE_AVATAR_ORIGIN: origin,
    HOMEPAGE_AVATAR_ANAM_KEY_ID: apiKeyId,
    HOMEPAGE_AVATAR_ANAM_PERSONA_ID: personaId,
    HOMEPAGE_AVATAR_ANAM_ORGANIZATION_ID: organizationId,
    HOMEPAGE_AVATAR_ANAM_KNOWLEDGE_GROUP_ID: knowledgeGroupId,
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
      if (request.method === 'POST' && url.pathname === `/v1/knowledge/groups/${knowledgeGroupId}/search`) {
        return Response.json([{ documentId, content: source.factPassages[0] }]);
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
  if (afterStartup) {
    process.env.NEXT_RUNTIME = 'nodejs';
    const { register } = await import('../instrumentation.ts');
    await register();
    afterStartup(diagnostics);
    await register();
  }
  const { approvedSources } = await import('../lib/homepage-avatar/approved-sources.ts');
  const source = approvedSources.find(({ id }) => id === 'service:web-design');
  process.env.HOMEPAGE_AVATAR_ANAM_SOURCE_BINDINGS ??= JSON.stringify([
    { sourceId: source.id, sourceRevision: source.revision, documentId },
  ]);
  const { NextRequest } = await import('next/server.js');
  const { GET, POST, DELETE } = await import('../app/api/homepage-avatar/session/route.ts');
  const { POST: resolveResource } = await import('../app/api/homepage-avatar/resources/route.ts');
  const { GET: openResource } = await import('../app/api/homepage-avatar/destination/route.ts');
  loader.deregister();

  function request(method, { url = endpoint, headers, body } = {}) {
    return new NextRequest(url, {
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

  return { GET, POST, resolveResource, openResource, request, start, hangUp, mints, mintStatuses, providerErrors, diagnostics };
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

function enabledLimit(count) {
  return {
    HOMEPAGE_AVATAR_VOICE_START_LIMIT_ENABLED: 'true',
    HOMEPAGE_AVATAR_VOICE_START_LIMIT_COUNT: count,
  };
}

async function exhaustLimit(limit) {
  const fixture = await liveRoute(enabledLimit(String(limit)));
  for (let index = 0; index < limit; index++) await fixture.hangUp(await fixture.start());
  await expectRejected(fixture, 429, undefined, 'capacity');
  assert.equal(fixture.mints.length, limit);
}

const cases = {
  'six sequential Voice session starts with the limit flag unset': () => startsAfterHangUp(),
  'an explicit false ignores the configured voice start count': () => startsAfterHangUp({
    HOMEPAGE_AVATAR_VOICE_START_LIMIT_ENABLED: 'false',
    HOMEPAGE_AVATAR_VOICE_START_LIMIT_COUNT: '2',
  }),
  [twoStartCase]: () => exhaustLimit(2),
  'five Voice session starts exhaust a five-start limit': () => exhaustLimit(5),
  'startup fixes the limit before the Voice session route loads': async () => {
    const fixture = await liveRoute(enabledLimit('2'), {
      afterStartup() {
        process.env.HOMEPAGE_AVATAR_VOICE_START_LIMIT_COUNT = '5';
      },
    });
    await fixture.hangUp(await fixture.start());
    await fixture.hangUp(await fixture.start());
    await expectRejected(fixture, 429, undefined, 'capacity');
    assert.equal(fixture.mints.length, 2);
    assert.deepEqual(fixture.diagnostics, []);
  },
  'startup reports invalid limits once and keeps rejecting starts until restart': async () => {
    const fixture = await liveRoute(enabledLimit('1'), {
      afterStartup(diagnostics) {
        assert.equal(diagnostics.length, 1);
        assert.match(diagnostics[0], /VOICE_START_LIMIT_COUNT.*at least 2/i);
        process.env.HOMEPAGE_AVATAR_VOICE_START_LIMIT_COUNT = '2';
      },
    });
    await expectRejected(fixture, 503);
    assert.equal(fixture.mints.length, 0);
    assert.equal(fixture.diagnostics.length, 1);
  },
  'the largest safe start limit admits a Voice session': async () => {
    const fixture = await liveRoute(enabledLimit('9007199254740991'));
    await fixture.hangUp(await fixture.start());
    assert.equal(fixture.mints.length, 1);
  },
  'concurrent requests across browsers share the last available start': async () => {
    const fixture = await liveRoute(enabledLimit('2'));
    await fixture.hangUp(await fixture.start());
    const responses = await Promise.all([
      fixture.POST(fixture.request('POST')),
      fixture.POST(fixture.request('POST')),
    ]);
    assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 429]);
    const rejected = responses.find(({ status }) => status === 429);
    assert.deepEqual(await rejected.json(), { error: 'capacity' });
    assert.equal(rejected.headers.get('set-cookie'), null);
    assert.equal(fixture.mints.length, 2);
    assert.deepEqual(fixture.providerErrors, []);
  },
  'rejected origins and invalid corpus do not use any starts': async () => {
    const fixture = await liveRoute(enabledLimit('2'));
    await expectRejected(fixture, 403, { origin: 'https://foreign.example' });
    const bindings = process.env.HOMEPAGE_AVATAR_ANAM_SOURCE_BINDINGS;
    process.env.HOMEPAGE_AVATAR_ANAM_SOURCE_BINDINGS = '[]';
    await expectRejected(fixture, 503);
    process.env.HOMEPAGE_AVATAR_ANAM_SOURCE_BINDINGS = bindings;
    assert.equal(fixture.mints.length, 0);
    await fixture.hangUp(await fixture.start());
    await fixture.hangUp(await fixture.start());
    await expectRejected(fixture, 429, undefined, 'capacity');
    assert.equal(fixture.mints.length, 2);
  },
  'a failed Anam mint uses one of the two starts': async () => {
    const fixture = await liveRoute(enabledLimit('2'));
    fixture.mintStatuses.push(500);
    await expectRejected(fixture, 503);
    await fixture.hangUp(await fixture.start());
    await expectRejected(fixture, 429, undefined, 'capacity');
    assert.equal(fixture.mints.length, 2);
  },
  'an open Voice session can ask for and open a Resource Card and end after quota exhaustion': async () => {
    const fixture = await liveRoute(enabledLimit('2'));
    await fixture.hangUp(await fixture.start());
    const attempt = await fixture.start();
    await expectRejected(fixture, 429, undefined, 'capacity');

    const { attemptId, sessionId, cookie } = attempt;
    const headers = { cookie };
    const statusUrl = `${endpoint}?attemptId=${attemptId}`;
    const unowned = await fixture.GET(fixture.request('GET', { url: statusUrl }));
    assert.equal((await unowned.json()).attemptStatus, 'unavailable');
    const status = await fixture.GET(fixture.request('GET', { url: statusUrl, headers }));
    assert.equal((await status.json()).attemptStatus, 'current');

    const resourceRequest = {
      url: `${avatarApi}/resources/`,
      body: {
        attemptId, sessionId, toolCallId: 'quota-tool-call', correlationId: 'quota-turn',
        query: 'Do you build e-commerce websites?', candidateResourceIds: ['service:web-design'],
      },
    };
    const unownedResource = await fixture.resolveResource(fixture.request('POST', resourceRequest));
    assert.equal(unownedResource.status, 404);
    const resource = await fixture.resolveResource(fixture.request('POST', { ...resourceRequest, headers }));
    assert.equal(resource.status, 200);
    const { facts, cards, sessionId: resourceSession } = await resource.json();
    assert.equal(resourceSession, sessionId);
    assert.match(facts, /e-commerce/);
    assert.equal(cards.length, 1);

    const url = new URL(cards[0].href, origin).href;
    const unownedCard = await fixture.openResource(fixture.request('GET', { url }));
    assert.equal(unownedCard.headers.get('location'), '/#contact');
    const card = await fixture.openResource(fixture.request('GET', { url, headers }));
    assert.equal(card.status, 303);
    assert.equal(card.headers.get('location'), '/services/web-design/');
    await fixture.hangUp(attempt);
    await expectRejected(fixture, 429, undefined, 'capacity');
    assert.equal(fixture.mints.length, 2);
  },
  'expired attempts do not restore the cumulative allowance': async () => {
    const fixture = await liveRoute(enabledLimit('2'));
    await fixture.start();
    const { attemptId, cookie } = await fixture.start();
    const now = Date.now();
    Date.now = () => now + 6 * 60_000;
    const status = await fixture.GET(fixture.request('GET', {
      url: `${endpoint}?attemptId=${attemptId}`, headers: { cookie },
    }));
    assert.equal((await status.json()).attemptStatus, 'unavailable');
    await expectRejected(fixture, 429, undefined, 'capacity');
    assert.equal(fixture.mints.length, 2);
  },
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
  ...[
    ['missing', undefined], ['empty', ''], ['non-numeric', 'invalid-fixture-value'],
    ['one', '1'], ['zero', '0'], ['negative', '-2'], ['fractional', '2.5'],
    ['exponential', '2e1'], ['hexadecimal', '0x2'], ['above safe integer', '9007199254740992'],
  ].map(([name, value]) => [`${name} limit count`, enabledLimit(value), /VOICE_START_LIMIT_COUNT.*safe decimal integer.*at least 2/i]),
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
  function runCase(name) {
    // Never forward local env files, account settings or credentials to the child.
    const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), name], {
      env: {}, encoding: 'utf8', timeout: 20_000,
    });
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stderr || child.stdout);
  }

  for (const name of Object.keys(cases)) test(name, () => runCase(name));
  test('a new server process has a fresh two-start allowance', () => {
    runCase(twoStartCase);
    runCase(twoStartCase);
  });
} else {
  await cases[caseName]();
}
