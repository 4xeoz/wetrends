const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = process.env.HOMEPAGE_AVATAR_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);

async function scrollToServices(page) {
  await page.locator('#subhero').evaluate((element) => {
    window.scrollTo({ top: element.offsetTop + innerHeight / 2, behavior: 'instant' });
    return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

async function expectCornerClipboard(page, guide, clipboard, close, placement) {
  await clipboard.waitFor({ state: 'visible' });
  const [avatar, panel, viewport] = await Promise.all([
    guide.boundingBox(),
    clipboard.boundingBox(),
    page.evaluate(() => ({ width: document.documentElement.clientWidth, height: innerHeight })),
  ]);
  assert.ok(viewport.width - (avatar.x + avatar.width) < 26, 'Avatar should be near the right edge');
  assert.ok(viewport.height - (avatar.y + avatar.height) < 32, 'Avatar should be near the bottom edge');
  assert.ok(placement === 'left' ? panel.x + panel.width <= avatar.x : panel.y + panel.height <= avatar.y,
    `Clipboard should be ${placement === 'left' ? 'to the left of' : 'above'} the corner Avatar: ${JSON.stringify({ avatar, panel })}`);
  assert.ok(panel.x >= 0 && panel.y >= 0 && panel.x + panel.width <= viewport.width && panel.y + panel.height <= viewport.height,
    `Clipboard should fit in the viewport: ${JSON.stringify({ panel, viewport })}`);
  assert.equal(await close.evaluate((button) => {
    const { x, y, width, height } = button.getBoundingClientRect();
    return document.activeElement === button && button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  }), true, 'Voice controls stay focused and reachable when Clipboard opens');
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.HOMEPAGE_AVATAR_TEST_CHROME || undefined,
  });

  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    let providerRequests = 0;
    let resourceRequests = 0;
    page.on('request', (request) => {
      if (request.url() === `${origin}/api/homepage-avatar/resources/`) resourceRequests += 1;
    });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === 'anam.ai' || url.hostname.endsWith('.anam.ai')) providerRequests += 1;
      return url.origin === origin ? route.continue() : route.abort();
    });

    await page.addInitScript(() => {
      const track = { readyState: 'live', stop() { this.readyState = 'ended'; } };
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async () => ({ getTracks: () => [track] }),
      });

      const fetch = window.fetch.bind(window);
      window.fetch = async (url, options) => {
        if (url !== '/api/homepage-avatar/resources/' ||
          JSON.parse(options.body).correlationId !== 'held-older-turn') return fetch(url, options);

        // Deliver the real route result late, even though the homepage cancels its fetch.
        const response = await fetch(url, { ...options, signal: undefined });
        const heldResult = await response.clone().json();
        await new Promise((resolve) => {
          Object.assign(window.clipboardJourney, { heldResult, release: resolve });
        });
        return response;
      };

      window.__wetrendsAvatarSubstitute = (callbacks, { attemptId: sessionId }) => ({
        async start() {
          callbacks.onSessionId(sessionId);
          callbacks.onReady(sessionId);
          const tool = (call) => callbacks.findPublicResources({
            sessionId,
            toolCallId: `tool-${call.correlationId}`,
            candidateResourceIds: ['case:nopeca'],
            ...call,
          });
          window.clipboardJourney = {
            turn: callbacks.onUserTurn,
            tool,
            ask(call) {
              callbacks.onUserTurn(call.correlationId);
              return tool(call);
            },
          };
        },
        getSessionId: () => sessionId,
        async stop() {},
      });
    });

    await page.goto(origin);
    const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
    const clipboard = guide.getByRole('region', { name: 'Clipboard' });
    const status = guide.getByRole('status');
    const noMatch = /No approved information.*Say what is missing.*enquiry route/;
    const staleSearch = /Discard this search.*current question/;
    await page.getByRole('button', { name: 'Decline', exact: true }).click();
    await guide.getByRole('button', { name: 'Start voice guide' }).click();
    await status.getByText('Ready. Ask a question in English.').waitFor();

    const openCard = async (name, pathname) => {
      const href = await clipboard.getByRole('link', { name }).getAttribute('href');
      const response = await page.request.get(new URL(href, origin).href, { maxRedirects: 0 });
      assert.equal(response.headers().location, pathname);
    };
    const ask = (call) => page.evaluate((request) => window.clipboardJourney.ask(request), call);
    const educationQuery = 'Could you show me an education website case study for an education team?';
    const admissionsQuery = 'What about an example of a university admissions website?';
    const education = await ask({
      correlationId: 'education-website',
      query: educationQuery,
    });
    assert.match(education, /Nopeca.*help parents understand the offer/s);
    await openCard(/Nopeca/, '/case-studies/nopeca/');
    assert.equal(await clipboard.getByRole('link').count(), 1);

    const close = guide.getByRole('button', { name: 'Close voice guide' });
    await close.focus();
    const beforeScroll = resourceRequests;
    await scrollToServices(page);
    await expectCornerClipboard(page, guide, clipboard, close, 'left');
    await openCard(/Nopeca/, '/case-studies/nopeca/');
    assert.equal(resourceRequests, beforeScroll, 'Scrolling reuses the cards already fetched in the Hero');

    const bothResources = await ask({
      correlationId: 'education-and-web-design',
      query: 'Do you design websites for education clients, and what web design services do you offer?',
      candidateResourceIds: ['case:nopeca', 'service:web-design'],
    });
    assert.match(bothResources, /help parents understand the offer/);
    assert.equal(bothResources.match(/Nopeca is a published/g)?.length, 1);
    assert.match(bothResources, /custom websites, e-commerce and Next\.js applications/);
    await openCard(/Nopeca/, '/case-studies/nopeca/');
    await openCard(/Web Design/, '/services/web-design/');
    assert.equal(await clipboard.getByRole('link').count(), 2);
    await expectCornerClipboard(page, guide, clipboard, close, 'left');

    assert.match(await ask({ correlationId: 'university-admissions', query: admissionsQuery }), noMatch);
    await clipboard.waitFor({ state: 'hidden' });

    await page.evaluate((query) => {
      window.clipboardJourney.olderReply = window.clipboardJourney.ask({ correlationId: 'held-older-turn', query });
    }, educationQuery);
    await page.waitForFunction(() => window.clipboardJourney.heldResult?.cards.length === 1);
    await clipboard.waitFor({ state: 'hidden' });
    const admissions = await ask({ correlationId: 'newest-turn', query: admissionsQuery });
    await clipboard.waitFor({ state: 'hidden' });
    assert.match(admissions, noMatch);
    const stale = await page.evaluate(() => {
      window.clipboardJourney.release();
      return window.clipboardJourney.olderReply;
    });
    assert.match(stale, staleSearch);
    assert.equal(await clipboard.count(), 0);

    const beforeMismatchedEvent = resourceRequests;
    const wrongSession = await ask({
      sessionId: 'deadbeef-0000-4000-8000-000000000001',
      correlationId: 'mismatched-session',
      query: educationQuery,
    });
    assert.match(wrongSession, staleSearch);
    assert.equal(resourceRequests, beforeMismatchedEvent);
    assert.equal(await clipboard.count(), 0);

    const unpublishedId = await ask({
      correlationId: 'unpublished-candidate',
      query: educationQuery,
      candidateResourceIds: ['case:unpublished-education'],
    });
    assert.match(unpublishedId, /Nopeca.*help parents understand the offer/s);
    assert.equal(await clipboard.count(), 0);

    assert.match(await ask({
      correlationId: 'invalid-candidate',
      query: educationQuery,
      candidateResourceIds: ['https://untrusted.example/case-study/'],
    }), noMatch);
    assert.equal(await clipboard.count(), 0);

    assert.match(await ask({
      correlationId: 'unknown-knowledge-document',
      query: 'Do you have an education website case study in the education draft?',
    }), noMatch);
    assert.equal(await clipboard.count(), 0);

    assert.match(await ask({
      correlationId: 'unverified-passage',
      query: 'Do you have an education website case study with new education results?',
    }), noMatch);
    assert.equal(await clipboard.count(), 0);

    assert.match(await ask({
      correlationId: 'web-service-no-card',
      query: 'What web design services does WeTrends offer?',
      candidateResourceIds: ['case:nopeca'],
    }), /custom websites, e-commerce and Next\.js applications/);
    assert.equal(await clipboard.count(), 0);

    await page.setViewportSize({ width: 390, height: 844 });
    await scrollToServices(page);
    await page.evaluate(() => window.clipboardJourney.turn('voice-only'));
    await clipboard.waitFor({ state: 'hidden' });
    const mobileResources = await ask({ correlationId: 'mobile-education', query: educationQuery });
    assert.match(mobileResources, /Nopeca.*help parents understand the offer/s);
    await expectCornerClipboard(page, guide, clipboard, close, 'above');
    await clipboard.getByRole('link', { name: /Nopeca/ }).click({ trial: true });
    await openCard(/Nopeca/, '/case-studies/nopeca/');

    const afterProviderEnd = await ask({
      correlationId: 'ended-during-search',
      query: 'Could you show me an education website case study before this session ends?',
    });
    assert.match(afterProviderEnd, noMatch);
    await clipboard.waitFor({ state: 'hidden' });

    await close.click();
    await status.getByText('Voice conversation ended.').waitFor();
    const beforeLateEvent = resourceRequests;
    assert.match(await ask({ correlationId: 'after-close', query: educationQuery }), staleSearch);
    assert.equal(resourceRequests, beforeLateEvent);
    assert.equal(await clipboard.count(), 0);
    assert.equal(await guide.getByRole('textbox').count(), 0);
    const contact = guide.getByRole('link', { name: 'Contact us' });
    assert.equal(await contact.getAttribute('href'), '/#contact');
    await contact.click();
    await page.waitForURL(`${origin}/#contact`);
    assert.equal(providerRequests, 0);
    console.log('PASS homepage Clipboard opens left on desktop and above on mobile without moving focus, preserves Hero cards, and excludes stale or unapproved results');
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
