const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = process.env.HOMEPAGE_AVATAR_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);

async function readTurn(page, call) {
  const response = page.waitForResponse((result) =>
    result.url() === `${origin}/api/homepage-avatar/resources/` &&
    result.request().method() === 'POST' &&
    result.request().postDataJSON().correlationId === call.correlationId);
  const answer = await page.evaluate((input) => window.askAvatar(input), call);
  const result = await (await response).json();
  return { answer, result };
}

async function ask(page, call, expected) {
  const { answer, result } = await readTurn(page, call);
  assert.match(answer, expected.passage);
  assert.equal(answer, result.facts);
  assert.equal(result.correlationId, call.correlationId);
  assert.equal(result.toolCallId, `tool-${call.correlationId}`);
  assert.equal(result.evidence.length, 1);
  assert.equal(result.evidence[0].sourceId, expected.sourceId);
  assert.match(result.evidence[0].sourceRevision, /^[a-f0-9]{64}$/);
  assert.deepEqual(result.cards.map((card) => card.sourceId), [expected.sourceId]);
  return answer;
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.HOMEPAGE_AVATAR_TEST_CHROME || undefined,
  });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.addInitScript(() => {
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async () => ({ getTracks: () => [{ stop() {} }] }),
      });
      window.__wetrendsAvatarSubstitute = (callbacks, { attemptId: sessionId }) => ({
        async start() {
          callbacks.onSessionId(sessionId);
          callbacks.onReady(sessionId);
          window.askAvatar = ({ correlationId, query, candidateResourceIds }) => {
            callbacks.onUserTurn(correlationId);
            return callbacks.findPublicResources({
              sessionId,
              correlationId,
              toolCallId: `tool-${correlationId}`,
              query,
              candidateResourceIds,
            });
          };
        },
        getSessionId: () => sessionId,
        async stop() {},
      });
    });

    await page.goto(origin);
    await page.getByRole('button', { name: 'Decline', exact: true }).click();
    const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
    await guide.getByRole('button', { name: 'Talk To Your Guide' }).click();
    await guide.getByRole('status').getByText('Ready. Ask a question in English.').waitFor();

    const headshots = await ask(page, {
      correlationId: 'team-headshots',
      query: 'Can you take individual headshots and a group photo for our team?',
      candidateResourceIds: ['case:savana-lounge', 'service:brand-identity', 'public:photoshoots'],
    }, {
      sourceId: 'public:photoshoots',
      passage: /consistent individual and group photography/i,
    });
    assert.doesNotMatch(headshots, /Savana Lounge|brand guidelines/i);
    const clipboard = guide.getByRole('region', { name: 'Clipboard' });
    const photoshootsLink = clipboard.getByRole('link', { name: /Photoshoots/ });
    const photoshootsHref = await photoshootsLink.getAttribute('href');

    await ask(page, {
      correlationId: 'conference-coverage',
      query: 'Do you offer photography and video for a corporate conference?',
      candidateResourceIds: ['public:events'],
    }, {
      sourceId: 'public:events',
      passage: /photography and video for conferences, launches, awards and company events/i,
    });
    const eventsLink = clipboard.getByRole('link', { name: /Corporate Events/ });
    const eventsHref = await eventsLink.getAttribute('href');
    assert.equal(await photoshootsLink.count(), 0);

    const partial = await ask(page, {
      correlationId: 'headshots-quote-terms',
      query: 'For the team headshots, can you book a studio in Brighton and guarantee a bespoke package for £500?',
      candidateResourceIds: ['public:photoshoots'],
    }, {
      sourceId: 'public:photoshoots',
      passage: /consistent individual and group photography/i,
    });
    assert.match(partial, /confirm the location, access and travel requirements in the quote/i);
    assert.doesNotMatch(partial, /Brighton|£500|guaranteed package/i);
    assert.equal(await page.getByRole('link', { name: 'Start Your Project' }).first().getAttribute('href'), '/#contact');

    await ask(page, {
      correlationId: 'restaurant-brand-example',
      query: 'Do you have a restaurant brand case study?',
      candidateResourceIds: ['case:savana-lounge'],
    }, {
      sourceId: 'case:savana-lounge',
      passage: /Savana Lounge.*independent restaurant/s,
    });
    await clipboard.getByRole('link', { name: /Savana Lounge/ }).waitFor();

    const unsupported = await readTurn(page, {
      correlationId: 'studio-booking',
      query: 'Can you reserve Studio 84 for 30 June and confirm the deposit?',
      candidateResourceIds: ['public:photoshoots', 'public:events'],
    });
    assert.match(unsupported.answer, /no approved information.*enquiry route/i);
    assert.equal(unsupported.result.facts, null);
    assert.deepEqual(unsupported.result.cards, []);
    await clipboard.waitFor({ state: 'hidden' });

    for (const [href, pathname, copy] of [
      [photoshootsHref, '/photoshoots/', /consistent individual and group photography/i],
      [eventsHref, '/events/corporate/', /photography and video for conferences/i],
    ]) {
      const publicPage = await page.request.get(new URL(href, origin).href);
      assert.equal(publicPage.status(), 200);
      assert.equal(publicPage.url(), `${origin}${pathname}`);
      const html = await publicPage.text();
      assert.match(html, copy);
      assert.ok(html.includes(`rel="canonical" href="https://wetrends.co.uk${pathname}"`));
    }

    await guide.getByRole('button', { name: 'Close voice guide' }).click();
    await guide.getByRole('status').getByText('Voice conversation ended.').waitFor();
    console.log('PASS homepage team headshots, conference coverage, partial and unknown scope, and official Clipboard links');
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
