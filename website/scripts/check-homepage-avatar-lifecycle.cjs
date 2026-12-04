const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = process.env.HOMEPAGE_AVATAR_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);
const idleTimeout = 1_500;
const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function installSubstitute(page) {
  await page.addInitScript(() => {
    const journey = { microphoneRequests: 0, attempts: [], holdReady: false };
    window.avatarLifecycle = journey;
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async ({ audio, video }) => {
      if (audio !== true || video !== false) throw new Error('Unexpected browser media permission');
      journey.microphoneRequests += 1;
      const track = { readyState: 'live', stop() { this.readyState = 'ended'; } };
      return { getTracks: () => [track] };
    } });

    window.__wetrendsAvatarSubstitute = (callbacks, { attemptId: sessionId }) => {
      const attempt = {
        sessionId,
        stops: 0,
        ready: () => callbacks.onReady(sessionId),
        disconnect: () => callbacks.onClosed(),
        visitorActivity: (speaking) => callbacks.onVisitorActivity?.(speaking),
        async playGuideAudio() {
          const context = new AudioContext();
          const output = context.createMediaStreamDestination();
          const oscillator = context.createOscillator();
          oscillator.connect(output);
          oscillator.start();
          await context.resume();
          callbacks.onGuideAudio?.(output.stream);
          attempt.silenceGuide = () => oscillator.stop();
          attempt.closeGuideAudio = () => {
            output.stream.getTracks().forEach((track) => track.stop());
            void context.close();
          };
        },
        ask: () => {
          const correlationId = 'lifecycle-turn';
          callbacks.onUserTurn(correlationId);
          return callbacks.findPublicResources({
            sessionId,
            toolCallId: 'lifecycle-tool',
            correlationId,
            query: 'What web design services does WeTrends offer?',
            candidateResourceIds: ['service:web-design'],
          });
        },
      };
      journey.attempts.push(attempt);
      return {
        async start(video, microphone) {
          attempt.video = video;
          attempt.track = microphone.getTracks()[0];
          callbacks.onSessionId(sessionId);
          if (!journey.holdReady) attempt.ready();
        },
        getSessionId: () => sessionId,
        async stop() {
          attempt.stops += 1;
          attempt.closeGuideAudio?.();
        },
      };
    };
  });
}

async function assertFallback(guide) {
  for (const [name, href] of [['Services', '/services/'], ['Case studies', '/case-studies/'], ['Contact us', '/#contact']]) {
    assert.equal(await guide.getByRole('link', { name, exact: true }).getAttribute('href'), href);
  }
}

async function assertReleased(page, index) {
  await page.waitForFunction((attemptIndex) => {
    const attempt = window.avatarLifecycle.attempts[attemptIndex];
    return attempt.stops > 0 && attempt.track.readyState === 'ended' &&
      !attempt.video.isConnected && attempt.video.srcObject === null;
  }, index);
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.HOMEPAGE_AVATAR_TEST_CHROME || undefined,
  });

  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    const sessionRequests = [];
    let resourceRequests = 0;
    let providerRequests = 0;
    await page.route('**/*', (route) => {
      const request = route.request();
      const target = new URL(request.url());
      if (target.hostname === 'anam.ai' || target.hostname.endsWith('.anam.ai')) providerRequests += 1;
      if (target.origin !== origin) return route.abort();
      if (target.pathname === '/api/homepage-avatar/session/') sessionRequests.push(request);
      if (target.pathname === '/api/homepage-avatar/resources/') resourceRequests += 1;
      return route.continue();
    });
    await installSubstitute(page);

    await page.goto(origin);
    const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
    const start = guide.getByRole('button', { name: 'Talk To Your Guide' });
    const ready = guide.getByRole('status').getByText('Ready. Ask a question in English.');
    await start.click();
    await ready.waitFor();

    const closeNotice = page.waitForResponse((response) =>
      response.url() === `${origin}/api/homepage-avatar/session/` && response.request().method() === 'DELETE');
    await page.evaluate(() => window.avatarLifecycle.attempts[0].disconnect());
    await guide.getByRole('status').getByText('The voice guide disconnected.', { exact: false }).waitFor({ timeout: 5_000 });
    await assertReleased(page, 0);
    await assertFallback(guide);
    assert.equal((await closeNotice).status(), 202);
    const firstSession = await page.evaluate(() => window.avatarLifecycle.attempts[0].sessionId);
    assert.deepEqual((await closeNotice).request().postDataJSON(), { attemptId: firstSession, sessionId: firstSession });

    const lateAnswer = await page.evaluate(async () => {
      const old = window.avatarLifecycle.attempts[0];
      old.ready();
      return old.ask();
    });
    assert.match(lateAnswer, /^Discard this search result/);
    assert.equal(resourceRequests, 0);
    assert.equal(providerRequests, 0);
    assert.equal(await page.evaluate(() => window.avatarLifecycle.microphoneRequests), 1);
    assert.equal(sessionRequests.filter((request) => request.method() === 'POST').length, 1);
    await start.waitFor();

    await page.evaluate(() => { window.avatarLifecycle.holdReady = true; });
    await start.click();
    const connecting = guide.getByRole('status').getByText('Connecting the voice guide…');
    await connecting.waitFor();
    await page.waitForFunction(() => window.avatarLifecycle.attempts[1]?.video);
    await delay(idleTimeout + 100);
    assert.equal(await connecting.isVisible(), true);

    await page.evaluate(() => window.avatarLifecycle.attempts[1].ready());
    await ready.waitFor();
    await delay(900);
    await page.evaluate(() => {
      const attempt = window.avatarLifecycle.attempts[1];
      attempt.visitorActivity(true);
      attempt.visitorActivity(false);
    });
    await delay(900);
    assert.equal(await ready.isVisible(), true, 'Visitor speech should renew the original deadline');
    await page.evaluate(() => window.avatarLifecycle.attempts[1].playGuideAudio());
    await delay(idleTimeout + 100);
    assert.equal(await ready.isVisible(), true, 'Guide playback should renew the visitor deadline');
    await page.evaluate(() => window.avatarLifecycle.attempts[1].silenceGuide());
    await delay(700);
    assert.equal(await ready.isVisible(), true, 'Silence should start after audible guide output stops');

    const idle = guide.getByRole('status').getByText('The voice conversation ended after a period of silence.', { exact: false });
    await idle.waitFor({ timeout: 4_000 });
    await assertReleased(page, 1);
    await assertFallback(guide);
    await start.waitFor();
    assert.match(await page.evaluate(() => window.avatarLifecycle.attempts[1].ask()), /^Discard this search result/);
    assert.equal(await page.evaluate(() => window.avatarLifecycle.microphoneRequests), 2);
    assert.equal(sessionRequests.filter((request) => request.method() === 'POST').length, 2);

    await page.clock.install();
    await page.evaluate(() => { window.avatarLifecycle.holdReady = false; });
    await start.click();
    await ready.waitFor();
    await page.evaluate(() => window.avatarLifecycle.attempts[2].visitorActivity(true));
    await page.clock.fastForward(idleTimeout + 100);
    assert.equal(await ready.isVisible(), true, 'An ongoing visitor speech event should postpone expiry');
    await page.clock.fastForward(10_000);
    await idle.waitFor();
    await assertReleased(page, 2);

    await start.click();
    await ready.waitFor();
    const navigationClose = page.waitForResponse((response) =>
      response.url() === `${origin}/api/homepage-avatar/session/` && response.request().method() === 'DELETE');
    await guide.getByRole('link', { name: 'Services', exact: true }).click();
    await page.waitForURL(`${origin}/services/`);
    await assertReleased(page, 3);
    assert.equal((await navigationClose).status(), 202);
    await page.goBack();
    await start.waitFor();
    const afterNavigation = await page.evaluate(async () => {
      const old = window.avatarLifecycle.attempts[3];
      old.ready();
      return old.ask();
    });
    assert.match(afterNavigation, /^Discard this search result/);
    assert.equal(await ready.isVisible(), false);
    assert.equal(await page.evaluate(() => window.avatarLifecycle.microphoneRequests), 4);
    assert.equal(sessionRequests.filter((request) => request.method() === 'POST').length, 4);
    assert.equal(resourceRequests, 0);
    assert.equal(providerRequests, 0);
    console.log('PASS homepage disconnect, bilateral idle, missing speech-end and navigation release');
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
