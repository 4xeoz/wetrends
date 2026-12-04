const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = process.env.HOMEPAGE_AVATAR_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);
const previewImage = `${origin}/images/homepage-avatar-guide.webp`;
const previewVideo = `${origin}/videos/website-preview-wetrends.mp4?persona-preview=substitute`;

async function assertStartOverMedia(start, media, guide) {
  // Wait for the intro before the trial click can scroll to the focusable action.
  const surface = await guide.elementHandle();
  await guide.page().waitForFunction((element) => getComputedStyle(element).opacity === '1', surface, { timeout: 5_000 });
  await start.click({ trial: true });
  const button = await start.boundingBox();
  const portrait = await media.boundingBox();
  assert.ok(button.x >= portrait.x && button.x + button.width <= portrait.x + portrait.width,
    'Talk To Your Guide fits the media width');
  assert.ok(button.y >= portrait.y && button.y + button.height <= portrait.y + portrait.height,
    'Talk To Your Guide is inside the visible media');
  const panel = await guide.boundingBox();
  assert.ok(Math.abs(panel.width - portrait.width) < 1 && Math.abs(panel.height - portrait.height) < 1,
    'The media fills the standby guide without an additional shell');
}

async function assertDesktopPortrait(page, media) {
  const frame = await media.boundingBox();
  const headline = await page.getByRole('heading', { level: 1 }).boundingBox();
  assert.ok(frame.width <= 440 && frame.height >= frame.width * 1.15,
    `The desktop Hero gives the guide a narrow portrait at ${page.viewportSize().width}px: ${JSON.stringify(frame)}`);
  assert.ok(frame.x > headline.x + headline.width, 'The portrait sits beside the Hero headline');
  assert.equal(await media.evaluate((element) => getComputedStyle(element).objectFit), 'cover',
    'The portrait fills the guide without stretching');
}

async function checkStandby(browser, { label, failVideo = false, ...options }) {
  const page = await browser.newPage(options);
  try {
    let tokens = 0;
    let videoRequests = 0;
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url === previewVideo) {
        videoRequests += 1;
        if (failVideo) return route.abort('failed');
      }
      if (url === `${origin}/api/homepage-avatar/session/` && route.request().method() === 'POST') tokens += 1;
      return new URL(url).origin === origin ? route.continue() : route.abort();
    });
    await page.addInitScript(() => {
      window.microphoneRequests = 0;
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async () => {
          window.microphoneRequests += 1;
          throw new DOMException('Synthetic denial', 'NotAllowedError');
        },
      });
    });

    const brokenPreview = failVideo ? page.waitForRequest(previewVideo) : null;
    assert.equal((await page.goto(origin)).status(), 200);
    const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
    const start = guide.getByRole('button', { name: 'Talk To Your Guide', exact: true });
    await start.waitFor({ timeout: 5_000 });
    assert.deepEqual(await guide.getByRole('button').allTextContents(), ['Talk To Your Guide']);
    assert.equal(await guide.getByRole('link').count(), 0);
    assert.equal((await guide.innerText()).trim(), 'Talk To Your Guide');
    const video = guide.locator('video');
    const image = guide.locator('img');
    if (options.reducedMotion === 'reduce' || failVideo) {
      await brokenPreview;
      await video.waitFor({ state: 'detached', timeout: 5_000 });
      const portrait = await image.elementHandle({ timeout: 5_000 });
      await page.waitForFunction((element) => element.naturalWidth > 0, portrait, { timeout: 5_000 });
      assert.equal(await image.evaluate((element) => element.currentSrc), previewImage);
      assert.equal(videoRequests > 0, failVideo);
    } else {
      const media = await video.elementHandle({ timeout: 5_000 });
      await page.waitForFunction((element) => element.currentTime > 0, media, { timeout: 5_000 });
      assert.deepEqual(await media.evaluate((element) => ({
        src: element.currentSrc,
        muted: element.muted,
        loop: element.loop,
        playsInline: element.playsInline,
        controls: element.controls,
      })), { src: previewVideo, muted: true, loop: true, playsInline: true, controls: false });
    }
    await assertStartOverMedia(start, image, guide);
    if (!options.hasTouch) {
      await assertDesktopPortrait(page, image);
      if (await video.count()) {
        assert.deepEqual(await video.boundingBox(), await image.boundingBox(), 'The preview and fallback share a frame');
        assert.equal(await video.evaluate((element) => getComputedStyle(element).objectFit), 'cover');
      }
      await start.focus();
      assert.equal(await start.evaluate((button) => {
        const outline = getComputedStyle(button);
        return button.matches(':focus-visible') && outline.outlineStyle === 'solid' && parseFloat(outline.outlineWidth) > 0;
      }), true, 'The standby action shows its keyboard focus');
    }
    assert.equal(await page.evaluate(() => window.microphoneRequests), 0);
    assert.equal(tokens, 0);
    console.log(`PASS ${label} standby shows the expected Persona media with a single action and no microphone or token requests`);
  } finally {
    await page.close();
  }
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.HOMEPAGE_AVATAR_TEST_CHROME || undefined,
  });
  try {
    await checkStandby(browser, { label: 'desktop 1280×800', viewport: { width: 1280, height: 800 } });
    await checkStandby(browser, { label: 'desktop 1440×900', viewport: { width: 1440, height: 900 } });
    await checkStandby(browser, { label: 'mobile', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await checkStandby(browser, { label: 'reduced motion', reducedMotion: 'reduce' });
    await checkStandby(browser, { label: 'video failure', failVideo: true });
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
