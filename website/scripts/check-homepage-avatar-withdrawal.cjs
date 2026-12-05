const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFile, rename, writeFile } = require('node:fs/promises');
const { isAbsolute } = require('node:path');
const { chromium } = require('playwright');

const origin = process.env.HOMEPAGE_AVATAR_TEST_ORIGIN;
const manifestPath = process.env.HOMEPAGE_AVATAR_TEST_MANIFEST;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(manifestPath && isAbsolute(manifestPath), 'Use a temporary substitute manifest dedicated to this check.');

const updatedMessage = 'The guide’s information changed.';
const sessionPath = '/api/homepage-avatar/session/';
const resourcesPath = '/api/homepage-avatar/resources/';
const nopecaQuestion = {
  correlationId: 'education-before-withdrawal',
  query: 'Could you show me an education website case study?',
  candidateResourceIds: ['case:nopeca'],
};
const webDesignQuestion = {
  correlationId: 'current-web-design',
  query: 'What web design services do you offer?',
  candidateResourceIds: ['service:web-design'],
};

async function replaceManifest(previous, bindings) {
  const temporaryPath = `${manifestPath}.${randomUUID()}`;
  await writeFile(temporaryPath, JSON.stringify({ ...previous, revision: randomUUID(), bindings }), { flag: 'wx', mode: 0o600 });
  await rename(temporaryPath, manifestPath);
}

async function main() {
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  assert.equal(manifest.verifiedKnowledgeGroupId, 'aaaaaaaa-0000-4000-8000-000000000004');
  assert.ok(manifest.bindings.every(({ documentId }) => documentId.startsWith('aaaaaaaa-0000-4000-8000-')));
  assert.ok(manifest.bindings.some(({ sourceId }) => sourceId === 'case:nopeca'));
  const remaining = manifest.bindings.filter(({ sourceId }) => sourceId !== 'case:nopeca');
  const browser = await chromium.launch({
    executablePath: process.env.HOMEPAGE_AVATAR_TEST_CHROME || undefined,
  });
  try {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    let providerRequests = 0;
    await context.route('**/*', (route) => {
      const target = new URL(route.request().url());
      if (target.hostname === 'anam.ai' || target.hostname.endsWith('.anam.ai')) providerRequests += 1;
      return target.origin === origin ? route.continue() : route.abort();
    });
    await page.addInitScript(({ sessionPath, resourcesPath }) => {
      const journey = window.withdrawalJourney = { tracks: [], sessions: [], closures: [] };
      const fetch = window.fetch.bind(window);
      window.fetch = async (input, options) => {
        if (journey.holdPolling && typeof input === 'string' && input.startsWith(sessionPath + '?')) {
          await new Promise((release) => { journey.releasePolling = release; });
        }
        const holdResult = input === resourcesPath && JSON.parse(options.body).correlationId === 'held-during-withdrawal';
        const response = await fetch(input, holdResult ? { ...options, signal: undefined } : options);
        if (input === sessionPath && options?.method === 'DELETE') {
          journey.closures.push(await response.clone().json());
        }
        if (holdResult) {
          const result = await response.clone().json();
          await new Promise((release) => Object.assign(journey, { heldResult: result, release }));
        }
        return response;
      };
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async () => {
          const track = { readyState: 'live', stop() { this.readyState = 'ended'; } };
          journey.tracks.push(track);
          return { getTracks: () => [track] };
        },
      });

      window.__wetrendsAvatarSubstitute = (callbacks, { attemptId: sessionId }) => ({
        async start() {
          callbacks.onSessionId(sessionId);
          callbacks.onReady(sessionId);
          const session = {
            sessionId,
            stopped: false,
            ask(call) {
              callbacks.onUserTurn(call.correlationId);
              return callbacks.findPublicResources({ ...call, sessionId, toolCallId: `tool-${call.correlationId}` });
            },
          };
          journey.sessions.push(session);
        },
        getSessionId: () => sessionId,
        async stop() {
          journey.sessions.find((session) => session.sessionId === sessionId).stopped = true;
        },
      });
    }, { sessionPath, resourcesPath });

    await page.goto(origin);
    const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
    const status = guide.getByRole('status');
    const clipboard = guide.getByRole('region', { name: 'Resources' });
    const start = guide.getByRole('button', { name: 'Talk To Your Guide' });
    const retry = guide.getByRole('button', { name: 'Try again', exact: true });
    const ready = status.getByText('Ready. Ask a question in English.');
    const ask = (index, call) => page.evaluate(({ index, call }) => window.withdrawalJourney.sessions[index].ask(call), { index, call });
    const expectClosure = async (index) => {
      await status.getByText(updatedMessage, { exact: true }).waitFor({ timeout: 5_000 });
      await clipboard.waitFor({ state: 'hidden' });
      const ended = await page.evaluate((index) => ({
        stopped: window.withdrawalJourney.sessions[index].stopped,
        track: window.withdrawalJourney.tracks[index].readyState,
        sessionId: window.withdrawalJourney.sessions[index].sessionId,
      }), index);
      assert.equal(ended.stopped, true);
      assert.equal(ended.track, 'ended');
      await page.waitForFunction((count) => window.withdrawalJourney.closures.length >= count, index + 1, { timeout: 8_000 });
      const close = await page.evaluate((index) => window.withdrawalJourney.closures[index], index);
      assert.equal(close.sessionId, ended.sessionId);
      assert.equal(close.status, 'terminal');
      assert.equal(close.exitStatus, 'CLOSED_BY_ENGINE');
      return ended.sessionId;
    };

    await page.getByRole('button', { name: 'Decline', exact: true }).click();
    await start.click();
    await ready.waitFor();
    const firstAnswer = await ask(0, nopecaQuestion);
    assert.match(firstAnswer, /Nopeca.*help parents/s);
    const nopecaLink = clipboard.getByRole('link', { name: /Nopeca/ });
    const originalHref = await nopecaLink.getAttribute('href');
    const openCard = async (activate, pathname) => {
      const [tab] = await Promise.all([context.waitForEvent('page', { timeout: 8_000 }), activate()]);
      await tab.waitForURL(`${origin}${pathname}`, { timeout: 15_000 });
      assert.equal(await tab.evaluate(() => window.opener), null);
      await tab.close();
    };
    await openCard(() => nopecaLink.click({ button: 'middle' }), '/case-studies/nopeca/');
    await openCard(() => nopecaLink.click({ modifiers: ['ControlOrMeta'] }), '/case-studies/nopeca/');

    const directlyOpened = await context.newPage();
    await directlyOpened.goto(new URL(originalHref, origin).href);
    assert.equal(directlyOpened.url(), `${origin}/case-studies/nopeca/`);
    await directlyOpened.close();

    // Keep the old anchor visible while the manifest changes, as between browser polls.
    await page.evaluate(() => { window.withdrawalJourney.holdPolling = true; });
    await replaceManifest(manifest, remaining);
    assert.equal(await nopecaLink.getAttribute('href'), originalHref);
    const homepage = await page.locator('html').elementHandle();
    await openCard(() => nopecaLink.click(), '/#contact');
    assert.equal(page.url(), `${origin}/`);
    assert.equal(await page.evaluate((root) => document.documentElement === root, homepage), true);
    assert.equal(await nopecaLink.isVisible(), true);
    await page.evaluate(() => {
      window.withdrawalJourney.holdPolling = false;
      window.withdrawalJourney.releasePolling?.();
    });
    const firstSessionId = await expectClosure(0);
    assert.equal(await page.getByRole('link', { name: 'Start Your Project' }).first().getAttribute('href'), '/#contact');
    console.log('PASS homepage withdraws a published Resource Card and ends the affected conversation without a follow-up');

    await retry.click();
    await ready.waitFor();
    assert.notEqual(await page.evaluate(() => window.withdrawalJourney.sessions[1].sessionId), firstSessionId);
    assert.match(await ask(1, nopecaQuestion), /No approved information/);
    assert.match(await ask(1, webDesignQuestion), /custom websites, e-commerce and Next\.js applications/);
    await clipboard.getByRole('link', { name: /Web Design/ }).waitFor();
    await page.evaluate((question) => {
      window.withdrawalJourney.pendingReply = window.withdrawalJourney.sessions[1].ask({
        ...question, correlationId: 'held-during-withdrawal',
      });
    }, webDesignQuestion);
    await page.waitForFunction(() => window.withdrawalJourney.heldResult?.cards.length === 1, null, { timeout: 5_000 });
    await replaceManifest(manifest, []);

    const stale = await page.evaluate(() => {
      window.withdrawalJourney.release();
      return window.withdrawalJourney.pendingReply;
    });
    assert.match(stale, /Discard this search result/);
    const secondSessionId = await expectClosure(1);
    const oldResourceRequest = await page.request.post(`${origin}${resourcesPath}`, {
      headers: { Origin: origin },
      data: { ...webDesignQuestion, attemptId: secondSessionId, sessionId: secondSessionId, toolCallId: 'retired-attempt' },
    });
    assert.equal(oldResourceRequest.status(), 409);
    assert.deepEqual(await oldResourceRequest.json(), { facts: null, cards: [] });
    assert.equal(await retry.count(), 0);
    const blocked = await page.request.post(`${origin}${sessionPath}`, { headers: { Origin: origin } });
    assert.equal(blocked.status(), 503);
    console.log('PASS fresh homepage call uses retained sources, a late result cannot return, and an empty corpus closes the exact call');

    const expiresAt = new Date(Date.now() + 3_000).toISOString();
    await replaceManifest(manifest, manifest.bindings.map((binding) =>
      binding.sourceId === 'case:nopeca' ? { ...binding, expiresAt } : binding));
    await retry.click({ timeout: 5_000 });
    await ready.waitFor({ timeout: 5_000 });
    assert.match(await ask(2, nopecaQuestion), /Nopeca.*help parents/s);
    await clipboard.getByRole('link', { name: /Nopeca/ }).waitFor();
    await expectClosure(2);
    await retry.click();
    await ready.waitFor();
    assert.match(await ask(3, nopecaQuestion), /No approved information/);
    assert.match(await ask(3, webDesignQuestion), /custom websites, e-commerce and Next\.js applications/);
    const webDesignLink = clipboard.getByRole('link', { name: /Web Design/ });
    await webDesignLink.focus();
    await openCard(() => page.keyboard.press('Enter'), '/services/web-design/');
    await ready.waitFor();
    assert.equal(providerRequests, 0);
    console.log('PASS an expired binding closes the old call and a fresh substitute call can still retrieve non-expired sources');
  } finally {
    await browser.close();
    await replaceManifest(manifest, manifest.bindings);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
