const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = process.env.HOMEPAGE_AVATAR_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);

function installCaptionSubstitute() {
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
    value: async () => {
      const microphone = { readyState: 'live', stop() { this.readyState = 'ended'; } };
      return { getTracks: () => [microphone] };
    },
  });
  window.captionSessions = [];
  window.__wetrendsAvatarSubstitute = (callbacks, { attemptId }) => {
    let sessionId = null;
    let audioContext;
    let stream;
    let timer;
    return {
      async start(video) {
        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 64;
        const paint = () => canvas.getContext('2d').fillRect(0, 0, canvas.width, canvas.height);
        paint();
        timer = setInterval(paint, 50);
        stream = canvas.captureStream(20);
        audioContext = new AudioContext();
        const output = audioContext.createMediaStreamDestination();
        stream.addTrack(output.stream.getAudioTracks()[0]);
        video.srcObject = stream;
        sessionId = attemptId;
        window.captionSessions.push(callbacks);
        callbacks.onSessionId(sessionId);
        callbacks.onReady(sessionId);
      },
      getSessionId: () => sessionId,
      async stop() {
        clearInterval(timer);
        stream.getTracks().forEach((track) => track.stop());
        await audioContext.close();
      },
    };
  };
}

async function emitCaption(page, event, session = 0) {
  await page.evaluate(({ caption, index }) => window.captionSessions[index].onCaption(caption), {
    caption: { endOfSpeech: false, interrupted: false, ...event },
    index: session,
  });
}

async function openGuide(browser, viewport) {
  const mobile = viewport.width < 768;
  const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' });
  await page.route('**/*', (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.addInitScript(installCaptionSubstitute);
  assert.equal((await page.goto(origin)).status(), 200);
  await page.getByRole('button', { name: 'Decline', exact: true }).click();
  const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
  const start = guide.getByRole('button', { name: /^(Start voice guide|Talk To Your Guide)$/ });
  const close = guide.getByRole('button', { name: 'Close voice guide' });
  await start.click();
  await close.waitFor({ timeout: 10_000 });
  const captions = guide.getByRole('region', { name: 'Live captions' });
  return { page, guide, captions, close, start };
}

function settleScroll(page) {
  return page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function stableCaptions(browser) {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const { page, guide, captions, close } = await openGuide(browser, viewport);
    try {
      await captions.waitFor({ timeout: 3_000 });
      const bounds = await Promise.all([captions.boundingBox(), close.boundingBox(), guide.boundingBox()]);
      const assertStable = async () => {
        await settleScroll(page);
        assert.deepEqual(await Promise.all([captions.boundingBox(), close.boundingBox(), guide.boundingBox()]), bounds);
      };

      await emitCaption(page, { role: 'user', id: 'visitor-1', content: 'Do you design education websites?' });
      await captions.getByText('You', { exact: true }).waitFor();
      await captions.getByText('Do you design education websites?', { exact: true }).waitFor();
      await assertStable();

      await emitCaption(page, { role: 'persona', id: 'guide-1', utteranceId: 'answer-1', content: 'Yes,' });
      await captions.getByText('Guide', { exact: true }).waitFor();
      await captions.getByText('Yes,', { exact: true }).waitFor();
      const latestWords = 'The latest words.';
      const longCaption = ' WeTrends designs websites for education clients and offers services across website design, content, and development.'.repeat(4) + ' ' + latestWords;
      await emitCaption(page, { role: 'persona', id: 'guide-1', utteranceId: 'answer-1', content: longCaption });
      const words = captions.getByText('Yes,' + longCaption, { exact: true });
      await words.waitFor();
      await assertStable();
      assert.equal(await words.evaluate((element, tail) => {
        const text = element.firstChild;
        const range = document.createRange();
        range.setStart(text, text.length - tail.length);
        range.setEnd(text, text.length);
        const newestText = range.getBoundingClientRect();
        const viewport = element.parentElement.getBoundingClientRect();
        return newestText.top >= viewport.top && newestText.bottom <= viewport.bottom;
      }, latestWords), true);

      await emitCaption(page, { role: 'persona', id: 'guide-1', utteranceId: 'answer-2', content: 'Here is an example.' });
      await captions.getByText('Here is an example.', { exact: true }).waitFor();
      assert.equal(await captions.getByText('You', { exact: true }).count(), 0);
      assert.equal(await captions.getByText('Yes,', { exact: false }).count(), 0);
      await emitCaption(page, { role: 'persona', id: 'guide-1', utteranceId: 'answer-2', content: '', endOfSpeech: true });
      await assertStable();
      assert.equal(await captions.getByText('Here is an example.', { exact: true }).isVisible(), true);
      await close.click();
    } finally {
      await page.close();
    }
  }
  console.log('PASS both speakers update one stable Live captions region on desktop and mobile');
}

async function captionsTravelWithVoiceSession(browser) {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 320, height: 568 }]) {
    const { page, guide, captions, close } = await openGuide(browser, viewport);
    try {
      await emitCaption(page, { role: 'persona', id: 'guide-1', content: 'This is your guide.' });
      const words = captions.getByText('This is your guide.', { exact: true });
      await words.waitFor();
      const originalCaption = await captions.elementHandle();
      const player = await guide.evaluateHandle((panel) => [...panel.querySelectorAll('video')]
        .find((video) => video.srcObject));
      const playerTime = await player.evaluate((video) => video.currentTime);
      await close.evaluate((button) => button.focus({ preventScroll: true }));

      await page.locator('#subhero').evaluate((element) => {
        window.scrollTo({ top: element.offsetTop + innerHeight / 2, behavior: 'instant' });
      });
      await settleScroll(page);
      assert.equal(await guide.evaluate((element) => getComputedStyle(element).position), 'fixed');
      assert.equal(await words.isVisible(), true);

      const step = page.getByText('Step 1 of 4', { exact: true });
      await step.evaluate((element) => {
        const top = element.getBoundingClientRect().top + scrollY - innerHeight * 0.68;
        window.scrollTo({ top, behavior: 'instant' });
      });
      await settleScroll(page);
      const [guideBox, stepBox] = await Promise.all([
        guide.boundingBox(),
        step.evaluate((element) => element.parentElement.getBoundingClientRect().top),
      ]);
      const dockGap = stepBox - guideBox.y - guideBox.height;
      assert.ok(dockGap >= 0 && dockGap <= 28, `Guide sits above the enquiry steps: ${dockGap}px`);
      assert.equal(await captions.evaluate((element, original) => element === original, originalCaption), true);
      assert.equal(await words.isVisible(), true);
      assert.equal(await close.evaluate((button) => document.activeElement === button), true);
      await page.waitForFunction(({ video, time }) => video.isConnected && video.currentTime > time, {
        video: player,
        time: playerTime,
      });
      assert.deepEqual(await player.evaluate((video) => video.srcObject.getTracks()
        .map((track) => [track.kind, track.readyState]).sort()), [['audio', 'live'], ['video', 'live']]);
      assert.equal(await page.evaluate(() => window.captionSessions.length), 1);
      await close.click();
    } finally {
      await page.close();
    }
  }
  console.log('PASS the same captions, playing media and controls follow the guide from Hero to corner and enquiry dock');
}

async function captionsClearWithVoiceSession(browser) {
  const { page, captions, start, close } = await openGuide(browser, { width: 1440, height: 900 });
  const say = (text, index) => emitCaption(page, { role: 'user', id: 'visitor', content: text }, index);
  try {
    await say('First session.');
    await captions.getByText('First session.', { exact: true }).waitFor();
    await close.click();
    await captions.waitFor({ state: 'hidden' });

    await say('Caption after closure.');
    await start.click();
    await captions.waitFor();
    assert.equal((await captions.textContent()).trim(), '');
    await say('Second session.', 1);
    await captions.getByText('Second session.', { exact: true }).waitFor();
    await say('Caption from the previous session.');
    await settleScroll(page);
    await captions.getByText('Second session.', { exact: true }).waitFor({ timeout: 3_000 });
    assert.equal(await captions.getByText('Caption from the previous session.', { exact: true }).count(), 0);

    await page.evaluate(() => window.captionSessions[1].onClosed());
    await captions.waitFor({ state: 'hidden' });
    await say('Caption after disconnect.', 1);
    await start.click();
    await captions.waitFor();
    assert.equal((await captions.textContent()).trim(), '');
    await say('Third session.', 2);
    await captions.getByText('Third session.', { exact: true }).waitFor();

    const closedOnNavigation = page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/api/homepage-avatar/session/' && response.request().method() === 'DELETE');
    await page.locator('header').getByRole('link', { name: 'Services', exact: true }).first().click();
    await page.waitForURL('**/services/');
    assert.equal((await closedOnNavigation).status(), 202);
    await page.goBack();
    await start.waitFor();
    await captions.waitFor({ state: 'hidden' });
  } finally {
    await page.close();
  }
  console.log('PASS ending, disconnecting and leaving the homepage clear captions and ignore late events');
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.HOMEPAGE_AVATAR_TEST_CHROME || undefined });
  try {
    await stableCaptions(browser);
    await captionsTravelWithVoiceSession(browser);
    await captionsClearWithVoiceSession(browser);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
