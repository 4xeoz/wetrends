const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = process.env.HOMEPAGE_AVATAR_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.HOMEPAGE_AVATAR_TEST_CHROME || undefined,
  });

  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    let providerRequests = 0;
    await page.route('**/*', (route) => {
      const target = new URL(route.request().url());
      if (target.hostname === 'anam.ai' || target.hostname.endsWith('.anam.ai')) providerRequests += 1;
      return target.origin === origin ? route.continue() : route.abort();
    });

    if (process.argv.includes('--disabled')) {
      await page.goto(origin);
      const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
      await guide.getByText('Voice conversations are currently unavailable.').waitFor({ timeout: 20_000 });
      for (const [name, href] of [['Services', '/services/'], ['Case studies', '/case-studies/'], ['Contact us', '/#contact']]) {
        assert.equal(await guide.getByRole('link', { name, exact: true }).getAttribute('href'), href);
      }
      const response = await page.request.post(`${origin}/api/homepage-avatar/session/`, { headers: { Origin: origin } });
      assert.equal(response.status(), 503);
      assert.equal(await guide.getByRole('button', { name: 'Start voice guide' }).count(), 0);
      assert.equal(providerRequests, 0);
      console.log('PASS default homepage fallback and disabled token endpoint');
      return;
    }

    let tokenResponse;
    let tokenRequests = 0;
    page.on('response', (response) => {
      if (response.url() === `${origin}/api/homepage-avatar/session/` && response.request().method() === 'POST') {
        tokenRequests += 1;
        tokenResponse = response;
      }
    });

    await page.addInitScript(() => {
      const track = { readyState: 'live', stop() { this.readyState = 'ended'; } };
      window.avatarJourney = { microphoneRequests: 0, mediaStops: 0, track, answers: [] };
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async ({ audio, video }) => {
        if (audio !== true || video !== false) throw new Error('Unexpected browser media permission');
        window.avatarJourney.microphoneRequests += 1;
        return { getTracks: () => [track] };
      } });

      window.__wetrendsAvatarSubstitute = (callbacks, { attemptId: sessionId, sessionToken }) => ({
        async start(video, microphone) {
          if (sessionToken !== `substitute-only.${sessionId}`) throw new Error('Unexpected substitute token');
          if (!(video instanceof HTMLVideoElement) || microphone.getTracks()[0] !== track) {
            throw new Error('The consented microphone and the homepage video must be used');
          }
          callbacks.onSessionId(sessionId);
          callbacks.onReady(sessionId);
          window.avatarJourney.ask = async ({
            correlationId = 'first-english-turn',
            query = 'What web design services does WeTrends offer?',
            candidateResourceIds = ['service:web-design'],
          } = {}) => {
            callbacks.onUserTurn(correlationId);
            const answer = await callbacks.findPublicResources({
              sessionId,
              toolCallId: `tool-${correlationId}`,
              correlationId,
              query,
              candidateResourceIds,
            });
            window.avatarJourney.answers.push(answer);
          };
        },
        getSessionId() { return sessionId; },
        async stop() { window.avatarJourney.mediaStops += 1; },
      });
    });

    const crossOrigin = await page.request.post(`${origin}/api/homepage-avatar/session/`, {
      headers: { Origin: 'http://127.0.0.1:1' },
    });
    await page.goto(origin);
    const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
    await guide.getByText('Anam processes your microphone audio').waitFor({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Decline', exact: true }).click();
    const privacyLink = guide.getByRole('link', { name: 'Privacy notice' });
    assert.equal(await privacyLink.getAttribute('href'), '/privacy/');
    await privacyLink.click();
    await page.waitForURL(`${origin}/privacy/`);
    const voiceNotice = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Homepage AI voice guide' }) });
    await voiceNotice.getByText(/choose Start voice guide and grant microphone access/).waitFor({ timeout: 5_000 });
    await voiceNotice.getByText(/WeTrends does not store conversation audio or dialogue/).waitFor();
    await voiceNotice.getByText(/Anam may retain other session reports/).waitFor();
    await page.goto(origin);
    assert.equal(await page.evaluate(() => window.avatarJourney.microphoneRequests), 0);
    assert.equal(tokenRequests, 0);
    assert.equal(crossOrigin.status(), 403);

    await guide.getByRole('button', { name: 'Start voice guide' }).click();
    await guide.getByRole('status').getByText('Ready. Ask a question in English.').waitFor();
    assert.equal(tokenRequests, 1);
    assert.equal(await page.evaluate(() => window.avatarJourney.microphoneRequests), 1);
    assert.equal(tokenResponse.status(), 200);
    assert.match(tokenResponse.headers()['cache-control'], /no-store/);
    const session = await tokenResponse.json();
    assert.deepEqual(Object.keys(session).sort(), ['attemptId', 'expiresInSeconds', 'mode', 'sessionToken']);
    assert.equal(session.expiresInSeconds, 120);
    assert.equal(session.mode, 'substitute');

    await page.evaluate(() => window.avatarJourney.ask());
    const [answer] = await page.evaluate(() => window.avatarJourney.answers);
    assert.match(answer, /custom websites, e-commerce and Next\.js applications/);

    const educationLookup = page.waitForResponse((response) => {
      return response.url() === `${origin}/api/homepage-avatar/resources/` &&
        response.request().method() === 'POST' &&
        response.request().postDataJSON().correlationId === 'education-portfolio-turn';
    });
    await page.evaluate(() => window.avatarJourney.ask({
      correlationId: 'education-portfolio-turn',
      query: 'Do you have an example of a website for an education organisation?',
      candidateResourceIds: ['case:nopeca'],
    }));
    const educationAnswer = await page.evaluate(() => window.avatarJourney.answers[1]);
    assert.match(educationAnswer, /Nopeca.*help parents understand the offer, find relevant information/s);
    assert.doesNotMatch(educationAnswer, /Published deliverables/);
    const educationResult = await (await educationLookup).json();
    assert.equal(educationResult.facts, educationAnswer);
    assert.equal(educationResult.correlationId, 'education-portfolio-turn');
    assert.equal(educationResult.sessionId, session.attemptId);
    assert.deepEqual(educationResult.evidence.map(({ sourceId }) => sourceId), ['case:nopeca']);
    assert.match(educationResult.evidence[0].sourceRevision, /^[a-f0-9]{64}$/);
    assert.deepEqual(educationResult.cards.map((card) => card.sourceId), ['case:nopeca']);
    const clipboard = guide.getByRole('region', { name: 'Clipboard' });
    const caseLink = clipboard.getByRole('link', { name: /Nopeca/ });
    assert.equal(await caseLink.getAttribute('href', { timeout: 5_000 }), '/case-studies/nopeca/');
    await clipboard.getByText('help parents understand the offer', { exact: false }).waitFor();
    assert.equal(await clipboard.locator('img').count(), 1);
    assert.match(await clipboard.locator('img').getAttribute('src'), /nopeca-mockup\.png/);
    const casePage = await page.request.get(`${origin}/case-studies/nopeca/`);
    assert.equal(casePage.status(), 200);
    const officialPage = await casePage.text();
    assert.match(officialPage, /Nopeca Case Study/);
    assert.match(officialPage, /rel="canonical" href="https:\/\/wetrends\.co\.uk\/case-studies\/nopeca\/"/);

    await page.evaluate(() => window.avatarJourney.ask({
      correlationId: 'cms-and-seo-turn',
      query: 'Would you set up a CMS and optimise my new site for search?',
      candidateResourceIds: ['service:web-design'],
    }));
    const websiteAnswer = await page.evaluate(() => window.avatarJourney.answers.at(-1));
    assert.match(websiteAnswer, /SEO Optimization.*CMS Integration/s);
    assert.equal(await clipboard.getByRole('link', { name: /Web Design/ }).getAttribute('href'), '/services/web-design/');
    assert.equal(await caseLink.count(), 0);
    const servicePage = await page.request.get(`${origin}/services/web-design/`);
    assert.equal(servicePage.status(), 200);
    assert.match(await servicePage.text(), /SEO Optimization.*CMS Integration/s);

    await page.evaluate(() => window.avatarJourney.ask({
      correlationId: 'website-launch-followup-turn',
      // The Persona expands "And what happens at launch?" with the active topic.
      query: 'What happens at launch for the website we discussed?',
      candidateResourceIds: [],
    }));
    assert.match(await page.evaluate(() => window.avatarJourney.answers.at(-1)), /testing, optimization, and deployment to your domain/);
    assert.equal(await clipboard.getByRole('link').count(), 0);

    await page.evaluate(() => window.avatarJourney.ask({
      correlationId: 'unpublished-quote-turn',
      query: 'How much would that website cost?',
      candidateResourceIds: ['service:web-design'],
    }));
    assert.match(await page.evaluate(() => window.avatarJourney.answers.at(-1)), /No approved information.*enquiry route/);
    assert.equal(await clipboard.getByRole('link').count(), 0);
    assert.equal(await guide.getByRole('link', { name: 'Contact us' }).getAttribute('href'), '/#contact');

    await page.evaluate(() => window.avatarJourney.ask({
      correlationId: 'unrelated-request-turn',
      query: 'Can you install a kitchen?',
      candidateResourceIds: ['service:web-design'],
    }));
    assert.match(await page.evaluate(() => window.avatarJourney.answers.at(-1)), /No approved information/);
    assert.equal(await clipboard.getByRole('link').count(), 0);

    const closeNotice = page.waitForResponse((response) => {
      return response.url() === `${origin}/api/homepage-avatar/session/` && response.request().method() === 'DELETE';
    });
    await guide.getByRole('button', { name: 'Close voice guide' }).click();
    await guide.getByRole('status').getByText('Voice conversation ended.').waitFor();
    assert.equal(await caseLink.count(), 0);
    await page.waitForFunction(() => window.avatarJourney.mediaStops === 1);
    assert.equal(await page.evaluate(() => window.avatarJourney.track.readyState), 'ended');
    assert.equal((await closeNotice).status(), 202);
    assert.equal(providerRequests, 0);
    console.log('PASS homepage opt-in, Nopeca Clipboard, CMS/SEO details, launch follow-up, quote fallback and local microphone release');
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
