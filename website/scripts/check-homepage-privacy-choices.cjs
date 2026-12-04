const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { gunzipSync } = require('node:zlib');

const origin = process.env.HOMEPAGE_AVATAR_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);
const consentKey = 'wetrends_analytics_consent';

function installVoiceSubstitute() {
  window.privacyGuide = { sessions: [], questions: [] };
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
    value: async () => ({ getTracks: () => [{ stop() {} }] }),
  });
  window.__wetrendsAvatarSubstitute = (callbacks, { attemptId }) => {
    let stream;
    let timer;
    return {
      async start(video) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 48;
        const context = canvas.getContext('2d');
        let frame = 0;
        const paint = () => {
          context.fillStyle = frame++ % 2 ? '#f5e9c7' : '#282031';
          context.fillRect(0, 0, 48, 48);
        };
        paint();
        stream = canvas.captureStream(20);
        timer = setInterval(paint, 50);
        video.srcObject = stream;
        window.privacyGuide.sessions.push({ attemptId, callbacks });
        callbacks.onSessionId(attemptId);
        callbacks.onReady(attemptId);
      },
      getSessionId: () => attemptId,
      sendUserMessage(text) {
        window.privacyGuide.questions.push({ text, attemptId });
      },
      async stop() {
        clearInterval(timer);
        stream?.getTracks().forEach((track) => track.stop());
      },
    };
  };
}

async function checkConversation(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  try {
    let documentLoads = 0;
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documentLoads += 1;
    });
    await page.route('**/*', (route) => {
      const { origin: target, pathname } = new URL(route.request().url());
      return target === origin && !pathname.startsWith('/ingest/') ? route.continue() : route.abort();
    });
    await page.addInitScript(installVoiceSubstitute);
    assert.equal((await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 60_000 })).status(), 200);
    await page.getByRole('button', { name: 'Decline', exact: true }).click();
    const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
    await guide.getByRole('button', { name: 'Talk To Your Guide' }).click();
    const input = guide.getByRole('textbox', { name: 'Type a question' });
    const draft = 'Could you share a website example?';
    const caption = 'Hello, how can I help?';
    await input.fill(draft);
    const session = await page.evaluate((content) => {
      const { attemptId, callbacks } = window.privacyGuide.sessions[0];
      callbacks.onCaption({ role: 'persona', id: 'privacy-guide-caption', content, endOfSpeech: true });
      return attemptId;
    }, caption);
    const captions = guide.getByRole('region', { name: 'Live captions' });
    await captions.getByText(caption).waitFor();
    const player = guide.locator('video');
    const originalPlayer = await player.elementHandle();
    await page.locator('#subhero').evaluate((section) => window.scrollTo({ top: section.offsetTop, behavior: 'instant' }));
    const scrollPosition = await page.evaluate(() => window.scrollY);
    assert.ok(scrollPosition > 0);
    const privacy = page.getByRole('button', { name: 'Privacy choices' });
    const dialog = page.getByRole('dialog', { name: 'Privacy choices' });
    const allow = dialog.getByRole('button', { name: 'Allow analytics' });
    const decline = dialog.getByRole('button', { name: 'Decline' });
    const assertContinuation = async (consent, panelOpen = false) => {
      assert.equal(documentLoads, 1, 'Privacy choices never requests a new main document');
      assert.equal(await page.evaluate(() => scrollY), scrollPosition);
      assert.equal(await page.evaluate((key) => localStorage.getItem(key), consentKey), consent);
      assert.equal(await player.evaluate((element, original) => element === original && element.srcObject.active, originalPlayer), true);
      assert.equal(await page.evaluate(() => window.privacyGuide.sessions.length), 1);
      if (!panelOpen) {
        assert.equal(await input.inputValue(), draft);
        assert.equal(await captions.getByText(caption).isVisible(), true);
      }
    };
    const restoredFocus = () => privacy.evaluate((button) => document.activeElement === button);

    await privacy.press('Enter');
    await dialog.waitFor({ timeout: 5000 });
    assert.equal(await decline.evaluate((button) => document.activeElement === button), true);
    await page.keyboard.press('Tab');
    assert.equal(await allow.evaluate((button) => document.activeElement === button), true);
    await assertContinuation('denied', true);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await restoredFocus(), true);
    await assertContinuation('denied');

    await privacy.press('Enter');
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await restoredFocus(), true);
    await assertContinuation('denied');

    await privacy.press('Enter');
    await allow.click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await restoredFocus(), true);
    await assertContinuation('granted');
    await guide.getByRole('button', { name: 'Send', exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.privacyGuide.questions), [{ text: draft, attemptId: session }]);
    await guide.getByRole('button', { name: 'Close voice guide' }).click();
    console.log('PASS Privacy choices preserves the current homepage, scroll, Voice session, Live captions and draft');
  } finally {
    await page.close();
  }
}

// The GA tag response is a substitute for Google's `ga-disable` contract. Its
// SDK-initiated and site-initiated sends share the browser network recorder.
const gaTag = `(() => {
  const id = new URL(document.currentScript.src).searchParams.get('id');
  const send = (event) => {
    if (window['ga-disable-' + id]) return;
    document.cookie = '_ga=analytics-substitute; Path=/; SameSite=Lax';
    fetch('https://www.google-analytics.com/g/collect?en=' + encodeURIComponent(event), {
      method: 'POST', mode: 'no-cors', keepalive: true,
    }).catch(() => {});
  };
  const layer = window.dataLayer ||= [];
  const dispatch = ([command, name]) => { if (command === 'event') send(name); };
  layer.forEach(dispatch);
  const push = layer.push.bind(layer);
  layer.push = (...entries) => { entries.forEach(dispatch); return push(...entries); };
  window.addEventListener('wetrends-test-ga-tick', () => send('sdk_event'));
})();`;

function postHogPayload(request) {
  let bytes = request.postDataBuffer();
  if (!bytes) return [];
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes);
  let body = bytes.toString();
  if (body.startsWith('data=')) {
    body = Buffer.from(new URLSearchParams(body).get('data'), 'base64').toString();
  }
  const payload = JSON.parse(body);
  return payload.batch ?? (Array.isArray(payload) ? payload : [payload]);
}

async function openAnalyticsPage(browser) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce',
    userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${browser.version()} Safari/537.36`,
  });
  const requests = { ga: [], ph: [], gaTags: 0, failed: null, retry: false, tagResponse: null, failAfterGrant: null, releaseFailure: null, paths: [] };
  try {
    // Exercise the capture path that PostHog uses for a website visitor.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { value: false });
      Object.defineProperty(navigator, 'userAgentData', { value: undefined });
    });
    await page.route('**/*', async (route) => {
      const request = route.request();
      const target = new URL(request.url());
      if (target.hostname === 'www.googletagmanager.com' && target.pathname === '/gtag/js') {
        requests.gaTags += 1;
        if (requests.tagResponse) await requests.tagResponse;
        return route.fulfill({ contentType: 'text/javascript', body: gaTag });
      }
      if (target.hostname === 'www.google-analytics.com') {
        requests.ga.push(target.searchParams.get('en'));
        return route.fulfill({ status: 204 });
      }
      if (target.origin !== origin) return route.abort();
      if (!target.pathname.startsWith('/ingest/')) return route.continue();
      requests.paths.push(`${request.method()} ${target.pathname}`);
      if (target.pathname.endsWith('/config.js')) return route.fulfill({ contentType: 'text/javascript', body: '' });
      if (request.method() === 'POST' && /^\/ingest\/(?:e|batch|i)\/?$/.test(target.pathname)) {
        const events = postHogPayload(request);
        requests.ph.push(...events);
        if (requests.retry && events.some(({ event }) => event === 'start_quote')) {
          requests.retry = false;
          requests.failed = events.find(({ event }) => event === 'start_quote').uuid;
          if (requests.failAfterGrant) await requests.failAfterGrant;
          return route.fulfill({ status: 503, json: {} });
        }
      }
      return route.fulfill({ json: { hasFeatureFlags: false, supportedCompression: [], status: 1 } });
    });
    return { page, requests };
  } catch (error) {
    await page.close();
    throw error;
  }
}

function disposition({ ga, ph, gaTags, paths }) {
  return { ga: ga.length, ph: ph.length, tags: gaTags, phRequests: paths.length };
}

function pokeNativeGa(page) {
  return page.evaluate(() => window.dispatchEvent(new Event('wetrends-test-ga-tick')));
}

async function waitForNetwork(requests, matches, description) {
  for (let attempt = 0; attempt < 80 && !matches(); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const { ga, ph, gaTags, paths } = requests;
  assert.ok(matches(), `${description} (${JSON.stringify({ ga, ph: ph.map(({ event }) => event), gaTags, paths })})`);
}

async function checkAnalytics(browser) {
  const { page, requests } = await openAnalyticsPage(browser);
  let releaseTag;
  requests.tagResponse = new Promise((resolve) => { releaseTag = resolve; });
  try {
    assert.equal((await page.goto(origin, { waitUntil: 'domcontentloaded' })).status(), 200);
    const privacy = page.getByRole('button', { name: 'Privacy choices' });
    const dialog = page.getByRole('dialog', { name: 'Privacy choices' });
    const action = async () => {
      await page.getByPlaceholder('John Smith').fill('Test visitor');
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByPlaceholder('john@example.com').waitFor();
      await page.getByRole('button', { name: 'Back', exact: true }).click();
    };
    const browserState = () => page.evaluate((key) => {
      const isAnalyticsId = (name) => /^(?:_ga|_gid|_gat|ph_|posthog)/i.test(name);
      return {
        consent: localStorage.getItem(key),
        cookieIds: document.cookie.split('; ').map((entry) => entry.split('=')[0]).filter(isAnalyticsId),
        localIds: Object.keys(localStorage).filter(isAnalyticsId),
        sessionIds: Object.keys(sessionStorage).filter(isAnalyticsId),
        essentials: [localStorage.getItem('necessary-local'), sessionStorage.getItem('necessary-session'),
          document.cookie.includes('necessary-cookie=keep')],
      };
    }, consentKey);
    const noIdentifiers = (consent, essentials = [null, null, false]) => ({
      consent, essentials, cookieIds: [], localIds: [], sessionIds: [],
    });
    const firstAllow = page.getByRole('button', { name: 'Allow analytics', exact: true });
    await firstAllow.waitFor();
    await action();
    assert.deepEqual(disposition(requests), { ga: 0, ph: 0, tags: 0, phRequests: 0 });
    assert.deepEqual(await browserState(), noIdentifiers(null));
    await firstAllow.press('Enter');
    await waitForNetwork(requests, () => requests.gaTags === 1, 'First grant requests the GA library');
    await action();
    await waitForNetwork(requests, () => requests.ph.some(({ event }) => event === '$pageview') &&
      requests.ph.some(({ event }) => event === 'start_quote'), 'First grant activates PostHog');
    releaseTag();
    await waitForNetwork(requests, () => requests.ga.includes('page_view') && requests.ga.includes('start_quote'),
      'GA activates after its script loads and still tracks the permitted enquiry');
    const grantedState = await browserState();
    assert.equal(grantedState.consent, 'granted');
    assert.ok(grantedState.cookieIds.includes('_ga'), 'The loaded GA tag can set its normal identifier');
    assert.ok(grantedState.localIds.some((key) => /^ph_.*_posthog$/.test(key)), 'PostHog has written its normal identifier');
    assert.ok(grantedState.sessionIds.length > 0);
    await page.evaluate(() => {
      localStorage.setItem('necessary-local', 'keep');
      sessionStorage.setItem('necessary-session', 'keep');
      document.cookie = 'necessary-cookie=keep; Path=/; SameSite=Lax';
      sessionStorage.setItem('posthog-old-identifier', 'old');
    });
    await privacy.press('Enter');
    await pokeNativeGa(page);
    await waitForNetwork(requests, () => requests.ga.includes('sdk_event'), 'Opening options keeps the current grant active');
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    assert.equal((await browserState()).consent, 'granted');
    requests.retry = true;
    await action();
    await waitForNetwork(requests, () => Boolean(requests.failed) && requests.ga.includes('start_quote'),
      'Both loaded providers collect the current enquiry event, including a real PostHog retry');
    const recorded = disposition(requests);
    await action();
    await privacy.press('Enter');
    await dialog.getByRole('button', { name: 'Decline', exact: true }).click();
    assert.deepEqual(await browserState(), noIdentifiers('denied', ['keep', 'keep', true]), 'Withdrawal immediately removes identifiers');
    const denied = disposition(requests);
    assert.equal(denied.ph, recorded.ph, 'Withdrawal drops PostHog events still waiting in the queue');
    await action();
    await pokeNativeGa(page);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await new Promise((resolve) => setTimeout(resolve, 3500));
    assert.deepEqual(disposition(requests), denied, 'Denied analytics never send a site event, SDK event, retry or page-leave');
    assert.deepEqual(await browserState(), noIdentifiers('denied', ['keep', 'keep', true]), 'SDKs cannot restore deleted identifiers');

    await privacy.press('Enter');
    await dialog.getByRole('button', { name: 'Allow analytics', exact: true }).click();
    await action();
    await waitForNetwork(requests, () => requests.ph.length > denied.ph && requests.ga.length > denied.ga,
      'Regrant restores analytics in the current document');
    assert.equal(requests.gaTags, 1, 'The loaded GA script is reused');
    const afterRegrant = requests.ph.slice(denied.ph);
    assert.ok(afterRegrant.some(({ event }) => event === 'start_quote'));
    assert.equal(requests.ph.filter(({ uuid }) => uuid === requests.failed).length, 1, 'Regrant does not revive the failed pre-withdrawal event');
    assert.notEqual(afterRegrant[0].properties.distinct_id, requests.ph[0].properties.distinct_id,
      'Regrant does not restore the cleared PostHog identifier');
    assert.equal((await browserState()).consent, 'granted');

    requests.retry = true;
    requests.failed = null;
    requests.failAfterGrant = new Promise((resolve) => { requests.releaseFailure = resolve; });
    await action();
    await waitForNetwork(requests, () => requests.failed, 'A PostHog request is in flight when consent is changed');
    await action();
    const beforeRapidChange = requests.ph.length;
    await privacy.press('Enter');
    await dialog.getByRole('button', { name: 'Decline', exact: true }).press('Enter');
    await privacy.press('Enter');
    await dialog.getByRole('button', { name: 'Allow analytics', exact: true }).press('Enter');
    requests.releaseFailure();
    await action();
    await waitForNetwork(requests, () => requests.ph.slice(beforeRapidChange).some(({ event }) => event === 'start_quote'),
      'A fresh enquiry after rapid regrant reaches PostHog');
    await new Promise((resolve) => setTimeout(resolve, 3500));
    assert.equal(requests.ph.slice(beforeRapidChange).filter(({ event }) => event === 'start_quote').length, 1,
      'Rapid regrant only collects the fresh enquiry');
    assert.equal(requests.ph.filter(({ uuid }) => uuid === requests.failed).length, 1,
      'An older request that failed after regrant cannot retry');
    console.log('PASS browser analytics network and storage follow first grant, withdrawal and regrant');
  } finally {
    releaseTag();
    requests.releaseFailure?.();
    await page.close();
  }
}

async function checkPublicAndPrivatePages(browser) {
  const { page, requests } = await openAnalyticsPage(browser);
  try {
    const publicUrl = `${origin}/privacy/`;
    const privateUrl = `${origin}/pay/privacy-regression-invalid-token/`;
    let mainDocuments = 0;
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) mainDocuments += 1;
    });
    await page.goto(publicUrl, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Privacy and cookies, in plain English.' }).waitFor();
    const privacy = page.getByRole('button', { name: 'Privacy choices' });
    const dialog = page.getByRole('dialog', { name: 'Privacy choices' });
    await page.getByRole('button', { name: 'Decline', exact: true }).press('Enter');
    await privacy.press('Enter');
    await dialog.getByRole('button', { name: 'Close', exact: true }).press('Enter');
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), consentKey), 'denied');
    await privacy.press('Enter');
    await dialog.getByRole('button', { name: 'Allow analytics', exact: true }).press('Enter');
    await waitForNetwork(requests, () => requests.ph.some(({ event }) => event === '$pageview') && requests.ga.includes('page_view'),
      'The public privacy page applies the same grant across both providers');
    assert.equal(mainDocuments, 1);
    assert.equal(page.url(), publicUrl);
    const onPublicPage = disposition(requests);
    await page.evaluate((url) => {
      localStorage.setItem('necessary-local', 'keep');
      sessionStorage.setItem('necessary-session', 'keep');
      document.cookie = 'necessary-cookie=keep; Path=/; SameSite=Lax';
      // A stale vendor decision can remain if a tab closes immediately after
      // saving the site decision, before the vendor consumes it.
      localStorage.setItem('wetrends_posthog_consent', '0');
      // Next App Router observes the same-document history change. Run the
      // loaded GA tag's native transport before any React route effect runs.
      history.pushState(null, '', url);
      window.dispatchEvent(new Event('wetrends-test-ga-tick'));
    }, privateUrl);
    await privacy.waitFor({ state: 'hidden' });
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await page.goto(privateUrl, { waitUntil: 'domcontentloaded' });
    // A streamed Next.js not-found page can retain the initial 200 status.
    await page.getByRole('heading', { name: /page not found/i }).waitFor();
    assert.equal(mainDocuments, 2);
    assert.equal(await privacy.count(), 0);
    await new Promise((resolve) => setTimeout(resolve, 3500));
    assert.deepEqual(disposition(requests), onPublicPage, 'The private route sends no optional analytics from old or fresh SDKs');
    assert.deepEqual(await page.evaluate((key) => [localStorage.getItem(key), localStorage.getItem('necessary-local'),
      sessionStorage.getItem('necessary-session'), document.cookie.includes('necessary-cookie=keep')], consentKey),
    ['granted', 'keep', 'keep', true]);
    await page.getByRole('link', { name: 'Back to Home' }).click();
    await privacy.waitFor();
    await waitForNetwork(requests, () => requests.gaTags === 2 && requests.ph.length > onPublicPage.ph,
      'Returning to the public site restores the saved grant');
    console.log('PASS public-page Privacy choices and private payment access without optional analytics');
  } finally {
    await page.close();
  }
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.HOMEPAGE_AVATAR_TEST_CHROME || undefined });
  try {
    const checks = { conversation: checkConversation, analytics: checkAnalytics, routes: checkPublicAndPrivatePages };
    for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(checks)) {
      assert.equal(typeof checks[name], 'function', `Unknown Privacy choices check: ${name}`);
      await checks[name](browser);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
