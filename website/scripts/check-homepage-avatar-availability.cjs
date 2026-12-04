const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = process.env.HOMEPAGE_AVATAR_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);
const sessionPath = '/api/homepage-avatar/session/';
const heroViewport = { width: 1495, height: 963 };
const checkingMessage = 'Checking voice availability…';
const unavailableMessage = 'Voice conversations are currently unavailable.';

async function openHomepage(browser, options, resolveAvailability) {
  const page = await browser.newPage(options);
  page.setDefaultTimeout(10_000);
  const requests = { availability: 0, token: 0, provider: 0 };
  let releaseAvailability;
  const held = new Promise((resolve) => { releaseAvailability = resolve; });
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === 'anam.ai' || url.hostname.endsWith('.anam.ai')) requests.provider += 1;
    if (url.origin !== origin) return route.abort();
    if (url.pathname !== sessionPath) return route.continue();
    if (route.request().method() === 'POST') requests.token += 1;
    if (route.request().method() !== 'GET' || url.search) return route.continue();
    requests.availability += 1;
    await held;
    return resolveAvailability(route);
  });
  await page.addInitScript(() => {
    window.microphoneRequests = 0;
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async () => {
        window.microphoneRequests += 1;
        throw new Error('The homepage must wait for an explicit voice start');
      },
    });
  });

  assert.equal((await page.goto(origin)).status(), 200);
  const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
  const status = guide.getByRole('status');
  const start = guide.getByRole('button', { name: 'Start voice guide' });
  const disclosure = guide.getByText('Anam processes your microphone audio', { exact: false });
  return { page, guide, status, start, disclosure, requests, releaseAvailability };
}

async function assertLinks(guide) {
  for (const [name, href] of [['Services', '/services/'], ['Case studies', '/case-studies/'], ['Contact us', '/#contact']]) {
    const link = guide.getByRole('link', { name, exact: true });
    assert.equal(await link.getAttribute('href'), href);
    await link.click({ trial: true });
  }
}

async function snapshot(page, guide) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return {
    panel: await guide.boundingBox(),
    fallback: await guide.getByRole('link', { name: 'Contact us', exact: true }).boundingBox(),
    nextSection: await page.locator('#subhero').boundingBox(),
    enquiryStep: await page.getByText('Step 1 of 4').boundingBox(),
  };
}

function assertStable(before, after) {
  let maxDelta = 0;
  for (const [name, dimensions] of Object.entries(before)) {
    for (const coordinate of ['x', 'y', 'width', 'height']) {
      const delta = Math.abs(dimensions[coordinate] - after[name][coordinate]);
      assert.ok(delta <= 1, `${name} ${coordinate} shifted by ${delta}px`);
      maxDelta = Math.max(delta, maxDelta);
    }
  }
  return maxDelta;
}

async function assertNoVoiceStart(page, requests) {
  assert.ok(requests.availability > 0, 'The homepage must request voice availability');
  assert.equal(requests.token, 0, 'Checking availability must not create a Voice session');
  assert.equal(requests.provider, 0, 'The loopback substitute must not call Anam');
  assert.equal(await page.evaluate(() => window.microphoneRequests), 0);
}

async function delayedSuccess(browser) {
  const {
    page, guide, status, start, disclosure, requests, releaseAvailability,
  } = await openHomepage(browser, { viewport: heroViewport, reducedMotion: 'no-preference' }, async (route) => {
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    assert.equal((await response.json()).available, true, 'The substitute must report available');
    await route.fulfill({ response });
  });

  try {
    const notice = page.getByRole('complementary', { name: 'Analytics preference' });
    await notice.getByRole('button', { name: 'Decline' }).click();
    await page.getByRole('button', { name: 'Privacy choices' }).waitFor();
    await guide.waitFor({ state: 'visible' });
    await guide.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
    assert.equal(await status.innerText(), checkingMessage);
    assert.equal(await start.count(), 0);
    assert.equal(await disclosure.isVisible(), false);
    await assertLinks(guide);
    await assertNoVoiceStart(page, requests);
    const before = await snapshot(page, guide);

    releaseAvailability();
    await start.waitFor({ state: 'visible' });
    assert.equal(await disclosure.isVisible(), true);
    assert.equal(await status.innerText(), 'Start a voice conversation in English.');
    const maxDelta = assertStable(before, await snapshot(page, guide));
    await assertNoVoiceStart(page, requests);
    console.log(`PASS delayed success keeps the Hero guide and nearby content stable (max ${maxDelta}px)`);
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    releaseAvailability();
    await page.close();
  }
}

async function unavailable(browser, { placement, resolveAvailability, outcome }) {
  const {
    page, guide, status, start, disclosure, requests, releaseAvailability,
  } = await openHomepage(browser, {
    viewport: placement === 'corner' ? { width: 320, height: 844 } : heroViewport,
    reducedMotion: 'reduce',
  }, resolveAvailability);

  try {
    await page.getByRole('complementary', { name: 'Analytics preference' }).getByRole('button', { name: 'Decline' }).click();
    await page.getByRole('button', { name: 'Privacy choices' }).waitFor();
    await guide.waitFor({ state: 'visible' });
    const step = page.getByText('Step 1 of 4');
    if (placement === 'corner') {
      await page.locator('#subhero').evaluate((section) => {
        window.scrollTo({ top: section.offsetTop + innerHeight / 2, behavior: 'instant' });
      });
    } else {
      await step.evaluate((element) => {
        window.scrollBy({ top: element.getBoundingClientRect().top - innerHeight * 0.6, behavior: 'instant' });
      });
    }
    // A trial click can scroll the page while the guide is still changing position.
    await page.waitForFunction(({ panel, indicator, placement }) => {
      const guideRect = panel.getBoundingClientRect();
      if (placement === 'corner') {
        return Math.abs(innerWidth - guideRect.right - 16) <= 1 &&
          Math.abs(innerHeight - guideRect.bottom - 16) <= 1;
      }
      const stepRect = indicator.getBoundingClientRect();
      return guideRect.top > 0 && guideRect.bottom < stepRect.top && stepRect.top < innerHeight &&
        Math.abs(guideRect.left - stepRect.left) <= 1 && Math.abs(guideRect.width - stepRect.width) <= 1;
    }, { panel: await guide.elementHandle(), indicator: await step.elementHandle(), placement });
    assert.equal(await status.innerText(), checkingMessage);
    await assertLinks(guide);
    const before = await snapshot(page, guide);
    if (placement === 'corner') {
      assert.ok(Math.abs(320 - before.panel.x - before.panel.width - 16) <= 1);
      assert.ok(Math.abs(844 - before.panel.y - before.panel.height - 16) <= 1);
    } else {
      assert.ok(before.panel.y > 0 && before.panel.y + before.panel.height < before.enquiryStep.y);
      assert.ok(before.enquiryStep.y < heroViewport.height);
    }

    releaseAvailability();
    await status.getByText(unavailableMessage, { exact: true }).waitFor();
    assert.equal(await start.count(), 0);
    assert.equal(await disclosure.isVisible(), false);
    const maxDelta = assertStable(before, await snapshot(page, guide));
    await assertLinks(guide);
    await assertNoVoiceStart(page, requests);
    console.log(`PASS ${outcome} keeps the ${placement} guide and nearby content stable (max ${maxDelta}px)`);
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    releaseAvailability();
    await page.close();
  }
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.HOMEPAGE_AVATAR_TEST_CHROME || undefined,
  });
  try {
    await delayedSuccess(browser);
    await unavailable(browser, {
      placement: 'corner',
      resolveAvailability: (route) => route.fulfill({ json: { available: false } }),
      outcome: 'confirmed unavailability',
    });
    await unavailable(browser, {
      placement: 'dock',
      resolveAvailability: (route) => route.abort('failed'),
      outcome: 'failed availability request',
    });
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
