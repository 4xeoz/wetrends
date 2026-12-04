const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = process.env.HOMEPAGE_AVATAR_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);
const sessionPath = '/api/homepage-avatar/session/';

async function withGuide(browser, test, { viewport, motion = 'reduce', keepConsent = false, early = false } = {}) {
  const page = await browser.newPage({ viewport, reducedMotion: motion });
  let providerRequests = 0;
  try {
    await page.route('**/*', (route) => {
      const target = new URL(route.request().url());
      if (target.hostname === 'anam.ai' || target.hostname.endsWith('.anam.ai')) providerRequests += 1;
      return target.origin === origin ? route.continue() : route.abort();
    });
    await page.addInitScript(({ sessionPath }) => {
      let pendingPermission;
      let pendingToken;
      const probe = window.avatarStartup = {
        tracks: [],
        connections: [],
        closures: [],
        closeRequests: [],
        closeFailures: [],
        tokenRequests: 0,
        permission: 'grant',
        token: 'normal',
        connection: 'ready',
        settlePermission() { pendingPermission(); },
        releaseToken() { pendingToken(); },
      };
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async ({ audio, video }) => {
          if (audio !== true || video !== false) throw new Error('Unexpected media request');
          const track = { readyState: 'live', stop() { this.readyState = 'ended'; } };
          probe.tracks.push(track);
          if (probe.permission === 'hold') {
            await new Promise((resolve) => { pendingPermission = resolve; });
          }
          if (probe.permission === 'deny') {
            throw new DOMException('Synthetic denial', 'NotAllowedError');
          }
          return { getTracks: () => [track] };
        },
      });

      const fetchRequest = window.fetch.bind(window);
      window.fetch = async (input, options) => {
        if (input === sessionPath && options?.method === 'DELETE') {
          probe.closeRequests.push(JSON.parse(options.body));
          const failure = probe.closeFailures.shift();
          if (failure === 'transport') throw new TypeError('Synthetic connection failure');
          if (failure === 'http') return new Response(null, { status: 503 });
          const response = await fetchRequest(input, options);
          probe.closures.push({
            hint: JSON.parse(options.body).sessionId,
            result: await response.clone().json(),
          });
          return response;
        }
        if (input !== sessionPath || options?.method !== 'POST') return fetchRequest(input, options);
        probe.tokenRequests += 1;
        if (probe.token === 'capacity') return new Response(null, { status: 429 });
        if (probe.token === 'unavailable') return new Response(null, { status: 503 });
        if (probe.token !== 'hold') return fetchRequest(input, options);
        const response = await fetchRequest(input, { method: 'POST' });
        await new Promise((resolve) => { pendingToken = resolve; probe.tokenWaiting = true; });
        return response;
      };

      window.__wetrendsAvatarSubstitute = (callbacks, { attemptId }) => {
        let sessionId = null;
        let settleConnection;
        let player;
        let videoStream;
        const connection = {
          attemptId,
          stops: 0,
          connect() {
            sessionId = attemptId;
            callbacks.onSessionId(sessionId);
            callbacks.onReady(sessionId);
            settleConnection?.();
          },
          reportUnverifiedId() {
            sessionId = attemptId;
            callbacks.onSessionId(sessionId);
          },
          disconnect() {
            callbacks.onClosed();
          },
          showFrame() {
            const canvas = document.createElement('canvas');
            canvas.width = 160;
            canvas.height = 200;
            const drawing = canvas.getContext('2d');
            drawing.fillStyle = '#238940';
            drawing.fillRect(0, 0, canvas.width, canvas.height);
            videoStream = canvas.captureStream(1);
            player.srcObject = videoStream;
          },
          async lateTool() {
            callbacks.onUserTurn('late-turn');
            return callbacks.findPublicResources({
              sessionId, correlationId: 'late-turn', toolCallId: 'late-tool',
              query: 'What web design services does WeTrends offer?',
              candidateResourceIds: ['service:web-design'],
            });
          },
        };
        return {
          async start(video) {
            player = video;
            probe.connections.push(connection);
            if (probe.connection === 'hold') {
              await new Promise((resolve) => { settleConnection = resolve; });
            } else {
              connection.connect();
            }
          },
          getSessionId() { return sessionId; },
          async stop() {
            connection.stops += 1;
            sessionId = null;
            videoStream?.getTracks().forEach((track) => track.stop());
          },
        };
      };
    }, { sessionPath });

    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
    if (early) {
      await page.getByRole('button', { name: 'Talk To Your Guide', includeHidden: true })
        .waitFor({ state: 'attached', timeout: 20_000 });
    } else {
      await guide.getByRole('button', { name: 'Talk To Your Guide' }).waitFor({ timeout: 20_000 });
    }
    const consent = page.getByRole('button', { name: 'Decline', exact: true });
    if (!keepConsent && await consent.isVisible()) await consent.click();
    await test(page, guide);
    assert.equal(providerRequests, 0);
  } finally {
    await page.close();
  }
}

async function expectGuideVisible(guide, context) {
  const frames = await guide.evaluate((element) => new Promise((resolve) => {
    const frames = [];
    function sample() {
      const { opacity, visibility } = getComputedStyle(element);
      frames.push([opacity, visibility]);
      if (frames.length === 4) resolve(frames);
      else requestAnimationFrame(sample);
    }
    sample();
  }));
  assert.ok(frames.every(([opacity, visibility]) => opacity === '1' && visibility === 'visible'),
    `${context}: Avatar should stay visible across consecutive frames. Got ${JSON.stringify(frames)}`);
}

async function holdMicrophone(page) {
  assert.equal(await page.evaluate(() => window.avatarStartup.tracks.length), 0,
    'The microphone is untouched before a visitor starts the guide');
  await page.evaluate(() => { window.avatarStartup.permission = 'hold'; });
}

async function expectWaitingForMicrophone(guide) {
  await guide.getByRole('status').getByText('Allow microphone access to continue.').waitFor();
  await guide.getByRole('button', { name: 'Cancel voice guide' }).waitFor();
}

async function expectFocusContinuity(browser, width) {
  const viewport = { width, height: 900 };
  for (const consentChoice of ['Allow analytics', 'Decline']) {
    await withGuide(browser, async (page, guide) => {
      await page.waitForFunction(() => getComputedStyle(document.querySelector('#homepage-avatar-guide')).opacity === '1');
      await holdMicrophone(page);
      await guide.getByRole('button', { name: 'Talk To Your Guide' }).click();
      await expectWaitingForMicrophone(guide);
      await page.keyboard.press('Tab');
      await expectGuideVisible(guide, `${width}px, Tab during microphone permission`);
      await guide.getByRole('button', { name: 'Cancel voice guide' }).focus();
      await page.getByRole('heading', { level: 1 }).click();
      await expectGuideVisible(guide, `${width}px, outside click during microphone permission`);
      await guide.getByRole('button', { name: 'Cancel voice guide' }).focus();
      await page.getByRole('button', { name: consentChoice, exact: true }).click();
      await expectGuideVisible(guide, `${width}px, ${consentChoice} during microphone permission`);
      assert.equal(await page.evaluate(() => window.avatarStartup.tracks.length), 1);
    }, { viewport, motion: 'no-preference', keepConsent: true });
  }

  await withGuide(browser, async (page, guide) => {
    await holdMicrophone(page);
    const start = page.getByRole('button', { name: 'Talk To Your Guide', includeHidden: true });
    assert.equal(await start.evaluate((button) => getComputedStyle(button.closest('section')).opacity), '0',
      `${width}px: keyboard test starts before the Avatar intro completes`);
    const focused = () => start.evaluate((button) => document.activeElement === button);
    for (let step = 0; step < 25 && !(await focused()); step++) await page.keyboard.press('Tab');
    assert.ok(await focused(), `${width}px: Tab can reach the Avatar before its intro completes`);
    await expectGuideVisible(guide, `${width}px, early keyboard focus`);
    await page.keyboard.press('Enter');
    await expectWaitingForMicrophone(guide);
    await page.keyboard.press('Tab');
    await expectGuideVisible(guide, `${width}px, Tab after early keyboard start`);
  }, { viewport, motion: 'no-preference', keepConsent: true, early: true });
}

async function expectFallback(guide, message, action = 'Talk To Your Guide') {
  await guide.getByRole('status').getByText(message, { exact: true }).waitFor({ timeout: 4_000 });
  await expectGuideVisible(guide, message);
  assert.equal(await guide.getByRole('link').count(), 0);
  assert.deepEqual(await guide.getByRole('button').allTextContents(), [action]);
}

const scenarios = {
  async firstFrame(page, guide) {
    const portrait = guide.locator('img:visible');
    await portrait.evaluate((image) => image.decode());
    await page.evaluate(() => { window.avatarStartup.connection = 'hold'; });
    await guide.getByRole('button', { name: 'Talk To Your Guide' }).click();
    await page.waitForFunction(() => window.avatarStartup.connections.length === 1);

    const video = guide.locator('video');
    const videoOpacity = () => video.evaluate((element) => getComputedStyle(element.parentElement).opacity);
    await guide.getByRole('status').getByText('Connecting the voice guide…').waitFor();
    await guide.getByRole('button', { name: 'Cancel voice guide' }).waitFor();
    assert.equal(await videoOpacity(), '0', 'The standby portrait remains during connection');
    await expectGuideVisible(guide, 'Delayed provider connection');

    await page.evaluate(() => window.avatarStartup.connections[0].connect());
    await guide.getByRole('status').getByText('Ready. Ask a question in English.').waitFor();
    await expectGuideVisible(guide, 'Delayed first live frame');
    assert.equal(await videoOpacity(), '0', 'Provider readiness does not cover the standby portrait with empty video');
    await page.evaluate(() => window.avatarStartup.connections[0].showFrame());
    await page.waitForFunction(() => {
      const video = document.querySelector('#homepage-avatar-guide video');
      return video?.videoWidth > 0 && getComputedStyle(video.parentElement).opacity === '1';
    });
    await expectGuideVisible(guide, 'After the first live frame');

    await guide.getByRole('button', { name: 'Close voice guide' }).click();
    await expectFallback(guide, 'Voice conversation ended.');
    assert.equal(await video.count(), 0);
    assert.equal(await portrait.count(), 1);
  },
  async permission(page, guide) {
    await page.clock.install();
    await page.evaluate(() => { window.avatarStartup.permission = 'hold'; });
    await guide.getByRole('button', { name: 'Talk To Your Guide' }).evaluate((button) => {
      button.click();
      button.click();
    });
    await page.clock.fastForward(20_000);
    await guide.getByRole('status').getByText('Allow microphone access to continue.').waitFor();
    assert.deepEqual(await page.evaluate(() => [window.avatarStartup.tracks.length, window.avatarStartup.tokenRequests]), [1, 0]);

    await guide.getByRole('button', { name: 'Cancel voice guide' }).click({ timeout: 4_000 });
    await expectFallback(guide, 'Voice guide startup cancelled.');
    await page.evaluate(() => window.avatarStartup.settlePermission());
    await page.waitForFunction(() => window.avatarStartup.tracks[0].readyState === 'ended');
    assert.equal(await page.evaluate(() => window.avatarStartup.tokenRequests), 0);
  },
  async timeout(page, guide) {
    await page.evaluate(() => { window.avatarStartup.token = 'hold'; });
    await guide.getByRole('button', { name: 'Talk To Your Guide' }).click();
    await page.waitForFunction(() => window.avatarStartup.tokenWaiting);
    await expectFallback(guide, 'The voice guide took too long to connect.', 'Try again');
    assert.equal(await page.evaluate(() => window.avatarStartup.tracks[0].readyState), 'ended');

    const lateNotice = page.waitForResponse((response) =>
      response.url() === origin + sessionPath && response.request().method() === 'DELETE', { timeout: 12_000 });
    await page.evaluate(() => window.avatarStartup.releaseToken());
    assert.equal((await lateNotice).status(), 202);
    await expectFallback(guide, 'The voice guide took too long to connect.', 'Try again');
    assert.equal(await page.evaluate(() => window.avatarStartup.connections.length), 0);
  },
  async cancelToken(page, guide) {
    await page.evaluate(() => { window.avatarStartup.token = 'hold'; });
    await guide.getByRole('button', { name: 'Talk To Your Guide' }).click();
    await page.waitForFunction(() => window.avatarStartup.tokenWaiting);
    await guide.getByRole('button', { name: 'Cancel voice guide' }).click();
    assert.equal(await page.evaluate(() => window.avatarStartup.tracks[0].readyState), 'ended');

    await page.evaluate(() => window.avatarStartup.releaseToken());
    await page.waitForFunction(() => window.avatarStartup.closures.length === 1, undefined, { timeout: 12_000 });
    assert.equal(await page.evaluate(() => window.avatarStartup.closures[0].result.status), 'session-not-observed');
    await expectFallback(guide, 'Voice guide startup cancelled.');
    assert.equal(await page.evaluate(() => window.avatarStartup.connections.length), 0);
  },
  async fallback(page, guide) {
    const start = guide.getByRole('button', { name: 'Talk To Your Guide' });
    const retry = guide.getByRole('button', { name: 'Try again', exact: true });
    await page.evaluate(() => { window.avatarStartup.permission = 'deny'; });
    await start.click();
    await expectFallback(guide, 'Microphone access was declined. Allow access in your browser.', 'Try again');
    assert.equal(await retry.evaluate((button) => button === document.activeElement), true);
    assert.equal(await page.evaluate(() => window.avatarStartup.tokenRequests), 0);

    await page.evaluate(() => {
      window.avatarStartup.permission = 'grant';
      window.avatarStartup.token = 'capacity';
    });
    await retry.click();
    await expectFallback(guide, 'The voice guide is busy.', 'Try again');
    assert.equal(await page.evaluate(() => window.avatarStartup.tracks[1].readyState), 'ended');

    await page.evaluate(() => { window.avatarStartup.token = 'unavailable'; });
    await retry.click();
    await expectFallback(guide, 'Voice conversations are currently unavailable.', 'Try again');
    assert.equal(await page.evaluate(() => window.avatarStartup.tracks[2].readyState), 'ended');

    await page.evaluate(() => {
      window.avatarStartup.token = 'normal';
      window.avatarStartup.connection = 'hold';
    });
    await retry.click();
    await page.waitForFunction(() => window.avatarStartup.connections.length === 1);
    await page.evaluate(() => window.avatarStartup.connections[0].disconnect());
    await expectFallback(guide, 'The voice guide could not connect.', 'Try again');
    assert.equal(await page.evaluate(() => window.avatarStartup.tracks[3].readyState), 'ended');

    await page.evaluate(() => { window.avatarStartup.connection = 'ready'; });
    await retry.click();
    await guide.getByRole('status').getByText('Ready. Ask a question in English.').waitFor();

    const navigation = page.getByRole('navigation').first();
    assert.equal(await navigation.getByRole('link', { name: 'Services', exact: true }).getAttribute('href'), '/services/');
    assert.equal(await navigation.getByRole('link', { name: 'Portfolio', exact: true }).getAttribute('href'), '/case-studies/');
    assert.equal(await page.getByRole('link', { name: 'Start Your Project' }).first().getAttribute('href'), '/#contact');
    await page.getByRole('button', { name: 'Privacy choices' }).waitFor();
  },
  async closeRetry(page, guide) {
    await guide.getByRole('button', { name: 'Talk To Your Guide' }).click();
    await guide.getByRole('status').getByText('Ready. Ask a question in English.').waitFor();
    await page.evaluate(() => { window.avatarStartup.closeFailures = ['http', 'transport']; });
    await guide.getByRole('button', { name: 'Close voice guide' }).click();
    await expectFallback(guide, 'Voice conversation ended.');
    assert.deepEqual(await page.evaluate(() => {
      const { tracks, connections } = window.avatarStartup;
      return [tracks[0].readyState, connections[0].stops];
    }), ['ended', 1]);

    await page.waitForFunction(() => window.avatarStartup.closures.length === 1, undefined, { timeout: 5_000 });
    const { requests, closure, id } = await page.evaluate(() => ({
      requests: window.avatarStartup.closeRequests,
      closure: window.avatarStartup.closures[0],
      id: window.avatarStartup.connections[0].attemptId,
    }));
    assert.deepEqual(requests, Array(3).fill({ attemptId: id, sessionId: id }));
    assert.equal(closure.result.status, 'terminal');
    assert.equal(closure.result.sessionId, id);
  },
  async lateConnection(page, guide) {
    await page.evaluate(() => { window.avatarStartup.connection = 'hold'; });
    await guide.getByRole('button', { name: 'Talk To Your Guide' }).click();
    await page.waitForFunction(() => window.avatarStartup.connections.length === 1);
    await guide.getByRole('button', { name: 'Cancel voice guide' }).click();
    await expectFallback(guide, 'Voice guide startup cancelled.');
    assert.equal(await page.evaluate(() => window.avatarStartup.tracks[0].readyState), 'ended');

    const lateFacts = await page.evaluate(async () => {
      const connection = window.avatarStartup.connections[0];
      connection.connect();
      return connection.lateTool();
    });
    const attemptId = await page.evaluate(() => window.avatarStartup.connections[0].attemptId);
    await page.waitForFunction((id) => window.avatarStartup.closures.some(({ hint }) => hint === id), attemptId, { timeout: 12_000 });
    const result = await page.evaluate((id) => window.avatarStartup.closures.find(({ hint }) => hint === id).result, attemptId);
    assert.equal(result.status, 'terminal');
    assert.equal(result.sessionId, attemptId);
    assert.ok(result.endTime && result.exitStatus);
    assert.match(lateFacts, /^Discard this search result/);
    await page.waitForFunction(() => window.avatarStartup.connections[0].stops >= 2);
    await expectFallback(guide, 'Voice guide startup cancelled.');
    assert.equal(await page.evaluate(() => window.avatarStartup.tokenRequests), 1);

    await page.evaluate(() => { window.avatarStartup.connection = 'ready'; });
    await guide.getByRole('button', { name: 'Talk To Your Guide' }).click();
    await guide.getByRole('status').getByText('Ready. Ask a question in English.').waitFor();
    assert.notEqual(await page.evaluate(() => window.avatarStartup.connections[1].attemptId), attemptId);
  },
};

async function closeWithList(page, guide, useUnverifiedHint = false) {
  await page.evaluate(() => { window.avatarStartup.connection = 'hold'; });
  await guide.getByRole('button', { name: 'Talk To Your Guide' }).click();
  await page.waitForFunction(() => window.avatarStartup.connections.length === 1);
  if (useUnverifiedHint) await page.evaluate(() => window.avatarStartup.connections[0].reportUnverifiedId());
  await guide.getByRole('button', { name: 'Cancel voice guide' }).click();
  await expectFallback(guide, 'Voice guide startup cancelled.');
  await page.waitForFunction(() => window.avatarStartup.closures.length === 1, undefined, { timeout: 12_000 });
  const details = await page.evaluate(() => ({
    closure: window.avatarStartup.closures[0],
    attemptId: window.avatarStartup.connections[0].attemptId,
  }));
  assert.equal(details.closure.hint, useUnverifiedHint ? details.attemptId : undefined);
  return details;
}

const listScenarios = {
  async delayedList(page, guide) {
    const { closure, attemptId } = await closeWithList(page, guide);
    assert.equal(closure.result.status, 'terminal');
    const providerId = (attemptId.startsWith('a') ? 'b' : 'a') + attemptId.slice(1);
    assert.equal(closure.result.sessionId, providerId);
    assert.ok(closure.result.endTime && closure.result.exitStatus);
  },
  async delayedListWithUnverifiedHint(page, guide) {
    const { closure, attemptId } = await closeWithList(page, guide, true);
    assert.equal(closure.result.status, 'terminal');
    const providerId = (attemptId.startsWith('a') ? 'b' : 'a') + attemptId.slice(1);
    assert.equal(closure.result.sessionId, providerId);
    assert.ok(closure.result.endTime && closure.result.exitStatus);
  },
  async fuzzyList(page, guide) {
    const { closure } = await closeWithList(page, guide);
    assert.deepEqual(closure.result, { status: 'identity-unconfirmed' });
  },
  async fuzzyListWithUnverifiedHint(page, guide) {
    const { closure } = await closeWithList(page, guide, true);
    assert.deepEqual(closure.result, { status: 'identity-unconfirmed' });
  },
};

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.HOMEPAGE_AVATAR_TEST_CHROME || undefined });
  try {
    const selected = process.argv.slice(2);
    const focusWidths = { desktopFocus: 1440, narrowFocus: 390 };
    const cases = { ...scenarios, ...listScenarios };
    for (const name of selected.length ? selected : [...Object.keys(focusWidths), ...Object.keys(scenarios)]) {
      if (name in focusWidths) {
        await expectFocusContinuity(browser, focusWidths[name]);
        console.log(`PASS ${name}`);
        continue;
      }
      const test = cases[name];
      assert.equal(typeof test, 'function', `Unknown startup scenario: ${name}`);
      await withGuide(browser, test);
      console.log(`PASS homepage Avatar startup: ${name}`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
