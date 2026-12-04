const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = process.env.HOMEPAGE_AVATAR_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);
const sessionPath = '/api/homepage-avatar/session/';

async function settleScroll(page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function expectCorner(guide, action) {
  await action.waitFor({ state: 'visible', timeout: 5_000 });
  const geometry = await guide.evaluate((element, label) => {
    const { top, right, bottom, width } = element.getBoundingClientRect();
    const button = [...element.querySelectorAll('button')].find((candidate) => candidate.textContent.trim() === label);
    const control = button.getBoundingClientRect();
    return {
      top, right, bottom, width,
      viewport: { width: innerWidth, height: innerHeight },
      canClick: button.contains(document.elementFromPoint(
        control.left + control.width / 2,
        control.top + control.height / 2,
      )),
    };
  }, await action.textContent());
  assert.ok(geometry.top > 0, `Guide should be in the viewport: ${JSON.stringify(geometry)}`);
  assert.ok(geometry.right <= geometry.viewport.width && geometry.bottom <= geometry.viewport.height);
  assert.ok(geometry.viewport.width - geometry.right < 26, 'Guide should be near the right edge');
  assert.ok(geometry.viewport.height - geometry.bottom < 32, 'Guide should be near the bottom edge');
  assert.ok(geometry.width <= 348, 'Corner guide should have a compact width');
  assert.equal(geometry.canClick, true, 'A visitor can hit the corner control');
}

async function scrollToServices(page) {
  await page.locator('#subhero').evaluate((element) => {
    window.scrollTo({ top: element.offsetTop + innerHeight / 2, behavior: 'instant' });
  });
  await settleScroll(page);
}

async function expectSameFocus(action) {
  assert.equal(await action.evaluate((button) => document.activeElement === button), true);
}

async function openHomepage(browser, options) {
  const page = await browser.newPage(options);
  const requests = { start: [], close: [] };
  await page.route('**/*', (route) => {
    const target = new URL(route.request().url());
    return target.origin === origin ? route.continue() : route.abort();
  });
  page.on('request', (request) => {
    if (request.url() !== origin + sessionPath) return;
    if (request.method() === 'POST') requests.start.push(request);
    if (request.method() === 'DELETE') requests.close.push(request);
  });
  await page.addInitScript(() => {
    let resolvePermission;
    let resolveConnection;
    const probe = window.avatarScroll = {
      microphoneTracks: [],
      connections: [],
      permissionHeld: false,
      connectionHeld: false,
      grantPermission() { resolvePermission(); },
      finishConnecting() { resolveConnection(); },
    };

    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async ({ audio, video }) => {
        if (audio !== true || video !== false) throw new Error('Unexpected media request');
        const track = { readyState: 'live', stop() { this.readyState = 'ended'; } };
        probe.microphoneTracks.push(track);
        if (probe.permissionHeld) await new Promise((resolve) => { resolvePermission = resolve; });
        return { getTracks: () => [track] };
      },
    });

    window.__wetrendsAvatarSubstitute = (callbacks, { attemptId, sessionToken }) => {
      let sessionId = null;
      let audioContext;
      let stream;
      let timer;
      const connection = { attemptId, stops: 0, video: null };
      return {
        async start(video, microphone) {
          if (sessionToken !== `substitute-only.${attemptId}` || !(video instanceof HTMLVideoElement)
            || microphone.getTracks()[0]?.readyState !== 'live') throw new Error('Unexpected avatar startup');
          connection.video = video;
          probe.connections.push(connection);

          if (probe.connectionHeld) await new Promise((resolve) => { resolveConnection = resolve; });

          const canvas = document.createElement('canvas');
          canvas.width = 160;
          canvas.height = 100;
          const ctx = canvas.getContext('2d');
          const paint = () => {
            ctx.fillStyle = 'rgb(200 44 91)';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.fillStyle = 'white';
            ctx.fillRect(Math.floor(performance.now() / 10) % canvas.width, 0, 10, canvas.height);
          };
          paint();
          timer = setInterval(paint, 50);
          stream = canvas.captureStream(20);

          audioContext = new AudioContext();
          const output = audioContext.createMediaStreamDestination();
          const silent = audioContext.createGain();
          silent.gain.value = 0;
          const oscillator = audioContext.createOscillator();
          oscillator.connect(silent).connect(output);
          oscillator.start();
          stream.addTrack(output.stream.getAudioTracks()[0]);
          video.srcObject = stream;

          sessionId = attemptId;
          callbacks.onSessionId(sessionId);
          callbacks.onReady(sessionId);
        },
        getSessionId() { return sessionId; },
        async stop() {
          connection.stops += 1;
          clearInterval(timer);
          stream?.getTracks().forEach((track) => track.stop());
          await audioContext?.close();
        },
      };
    };
  });

  assert.equal((await page.goto(origin)).status(), 200);
  const notice = page.getByRole('complementary', { name: 'Analytics preference' });
  await notice.getByRole('button', { name: 'Decline' }).waitFor({ timeout: 20_000 });
  assert.notEqual(await notice.evaluate((element) => getComputedStyle(element).position), 'fixed');

  const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
  const start = guide.getByRole('button', { name: 'Start voice guide' });
  const disclosure = guide.getByText('Anam processes your microphone audio', { exact: false });
  await disclosure.waitFor({ timeout: 20_000 });
  return { page, notice, guide, start, disclosure, requests };
}

async function idleScroll(browser) {
  const { page, guide, start, disclosure, requests } = await openHomepage(browser, {
    viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce',
  });
  const originalGuide = await guide.elementHandle();
  const nextSection = page.locator('#subhero');
  const nextSectionTop = await nextSection.evaluate((element) => element.offsetTop);
  await start.focus();
  await scrollToServices(page);
  await expectCorner(guide, start);
  assert.equal(await disclosure.isVisible(), true);
  await expectSameFocus(start);
  assert.equal(await guide.evaluate((element, original) => element === original, originalGuide), true);
  assert.equal(await nextSection.evaluate((element) => element.offsetTop), nextSectionTop);
  assert.equal(await page.evaluate(() => window.avatarScroll.microphoneTracks.length), 0);
  assert.equal(requests.start.length, 0);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await settleScroll(page);
  assert.ok((await guide.boundingBox()).width > 348, 'Guide should return to its full Hero width');
  await expectSameFocus(start);
  await page.close();
  console.log('PASS homepage shows the same focused voice entry and microphone notice after scrolling away and back');
}

async function welcomeAndTravel(browser) {
  const { page, notice, guide } = await openHomepage(browser, {
    viewport: { width: 1440, height: 1400 }, reducedMotion: 'no-preference',
  });
  await notice.getByRole('button', { name: 'Decline' }).click();
  await settleScroll(page);
  const hero = await guide.boundingBox();
  assert.ok(hero.width > 600, `Guide should first show at full Hero size: ${hero.width}px`);

  const widths = [];
  for (const top of [240, 480, 240]) {
    await page.evaluate((position) => window.scrollTo({ top: position, behavior: 'instant' }), top);
    await settleScroll(page);
    widths.push((await guide.boundingBox()).width);
  }
  assert.ok(hero.width > widths[0] && widths[0] > widths[1] && widths[1] > 320, String(widths));
  assert.equal(widths[0], widths[2], 'Reversing the scroll restores the previous size');
  await page.close();
  console.log('PASS the Avatar opens at Hero size and scales in both scroll directions');
}

async function cancelFromCorner(browser) {
  const { page, guide, start, requests } = await openHomepage(browser, {
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  });
  await page.evaluate(() => { window.avatarScroll.permissionHeld = true; });
  await scrollToServices(page);
  await expectCorner(guide, start);
  await start.focus();
  await start.evaluate((button) => {
    button.click();
    button.click();
  });
  await guide.getByRole('status').getByText('Allow microphone access to continue.').waitFor();
  const cancel = guide.getByRole('button', { name: 'Cancel voice guide' });
  await expectSameFocus(cancel);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await settleScroll(page);
  await scrollToServices(page);
  await expectCorner(guide, cancel);
  assert.equal(await page.evaluate(() => window.avatarScroll.microphoneTracks.length), 1);
  assert.equal(requests.start.length, 0);
  await expectSameFocus(cancel);
  await page.keyboard.press('Space');
  await guide.getByRole('status').getByText('Voice guide startup cancelled.').waitFor();
  await page.evaluate(() => window.avatarScroll.grantPermission());
  await page.waitForFunction(() => window.avatarScroll.microphoneTracks[0].readyState === 'ended');
  assert.equal(requests.start.length, 0);
  await page.close();
  console.log('PASS mobile corner start deduplicates permission and retains keyboard cancellation through a return to the Hero');
}

async function mediaFollowsScroll(browser) {
  const { page, guide, start, requests } = await openHomepage(browser, {
    viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference',
  });
  await page.evaluate(() => { window.avatarScroll.connectionHeld = true; });
  await scrollToServices(page);
  await expectCorner(guide, start);
  await start.focus();
  await page.keyboard.press('Enter');
  const cancel = guide.getByRole('button', { name: 'Cancel voice guide' });
  await guide.getByRole('status').getByText('Connecting the voice guide…').waitFor();
  await page.waitForFunction(() => window.avatarScroll.connections.length === 1);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await settleScroll(page);
  assert.ok((await guide.boundingBox()).width > 348, 'Connecting guide should return to the Hero');
  await scrollToServices(page);
  await expectCorner(guide, cancel);
  await expectSameFocus(cancel);
  await page.evaluate(() => window.avatarScroll.finishConnecting());
  await guide.getByRole('status').getByText('Ready. Ask a question in English.').waitFor();
  const close = guide.getByRole('button', { name: 'Close voice guide' });
  await expectCorner(guide, close);

  const player = guide.locator('video');
  await page.waitForFunction(() => window.avatarScroll.connections[0].video.currentTime > 0);
  const originalVideo = await player.elementHandle();
  const before = await player.evaluate((video) => video.currentTime);

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await settleScroll(page);
  assert.ok((await guide.boundingBox()).width > 348, 'Live guide should return to the Hero');
  await expectSameFocus(close);
  await page.setViewportSize({ width: 760, height: 800 });
  await scrollToServices(page);
  await expectCorner(guide, close);
  await page.waitForFunction((initialTime) => window.avatarScroll.connections[0].video.currentTime > initialTime, before);

  assert.equal(await player.evaluate((video, original) => video === original && !video.paused, originalVideo), true);
  assert.deepEqual(await player.evaluate((video) => video.srcObject.getTracks().map((track) => [track.kind, track.readyState]).sort()), [
    ['audio', 'live'], ['video', 'live'],
  ]);
  assert.equal(await page.evaluate(() => window.avatarScroll.microphoneTracks.length), 1);
  assert.equal(requests.start.length, 1);
  const session = await (await requests.start[0].response()).json();

  await expectSameFocus(close);
  await page.keyboard.press('Enter');
  await guide.getByRole('status').getByText('Voice conversation ended.').waitFor();
  await page.waitForFunction(() => window.avatarScroll.connections[0].stops === 1);
  assert.equal(await page.evaluate(() => window.avatarScroll.microphoneTracks[0].readyState), 'ended');
  assert.equal(await player.count(), 0);
  assert.deepEqual(requests.close.map((request) => request.postDataJSON()), [
    { attemptId: session.attemptId, sessionId: session.attemptId },
  ]);
  assert.equal((await requests.close[0].response()).status(), 202);
  await page.close();
  console.log('PASS connecting and active guide preserve focus, advancing playback, live tracks and one session across scroll and resize');
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.HOMEPAGE_AVATAR_TEST_CHROME || undefined,
  });

  try {
    await idleScroll(browser);
    await welcomeAndTravel(browser);
    await cancelFromCorner(browser);
    await mediaFollowsScroll(browser);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
