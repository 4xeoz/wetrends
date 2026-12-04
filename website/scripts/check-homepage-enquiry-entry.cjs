const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = process.env.HOMEPAGE_AVATAR_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);

async function openPage(browser, options = {}, delayScripts = false) {
  const page = await browser.newPage({
    viewport: { width: 1495, height: 963 },
    reducedMotion: 'no-preference',
    ...options,
  });
  await page.route('**/*', async (route) => {
    if (new URL(route.request().url()).origin !== origin) return route.abort();
    if (delayScripts && route.request().resourceType() === 'script') {
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    return route.continue();
  });
  return page;
}

async function expectEnquiryHeading(page) {
  const heading = page.getByRole('heading', { name: "Let's Work Together" });
  await heading.waitFor({ timeout: 20_000 });
  await page.waitForFunction((element) => {
    const bounds = element.getBoundingClientRect();
    return bounds.top >= 0 && bounds.bottom <= innerHeight && Number(getComputedStyle(element.parentElement).opacity) > 0.95;
  }, await heading.elementHandle(), { timeout: 5_000 });
  assert.equal(new URL(page.url()).hash, '#contact');
}

async function expectDocked(page) {
  const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
  const step = page.getByText('Step 1 of 4');
  await page.waitForFunction(({ panel, indicator }) => {
    const guide = panel.getBoundingClientRect();
    const steps = indicator.parentElement.getBoundingClientRect();
    const gap = steps.top - guide.bottom;
    return guide.top > 0 && guide.bottom < innerHeight && gap >= 0 && gap <= 28 &&
      Math.abs(guide.left - steps.left) < 2 && Math.abs(guide.width - steps.width) < 2;
  }, { panel: await guide.elementHandle(), indicator: await step.elementHandle() }, { timeout: 5_000 });
}

async function freshEnquiry(browser, { delayed = false, releaseOff = false } = {}) {
  const page = await openPage(browser, {}, delayed);
  try {
    assert.equal((await page.goto(`${origin}/#contact`)).status(), 200);
    const notice = page.getByRole('complementary', { name: 'Analytics preference' });
    await notice.getByRole('button', { name: 'Decline' }).waitFor({ timeout: 20_000 });
    assert.equal(await notice.getByRole('button', { name: 'Allow analytics' }).isVisible(), true);
    assert.equal(await notice.evaluate((element) => getComputedStyle(element).position === 'fixed'), releaseOff);
    await expectEnquiryHeading(page);
    if (!releaseOff) await expectDocked(page);
  } finally {
    await page.close();
  }
  console.log(`PASS a first visit reaches the enquiry heading with ${releaseOff ? 'the release switch off and floating analytics choice' : delayed ? 'delayed scripts, inline analytics choice and desktop dock' : 'inline analytics choice and desktop dock'}`);
}

async function savedEnquiryAndReload(browser) {
  const page = await openPage(browser, {
    storageState: { cookies: [], origins: [{ origin, localStorage: [{ name: 'wetrends_analytics_consent', value: 'denied' }] }] },
  });
  await page.addInitScript(() => {
    window.enquiryScrollRequests = 0;
    const scrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (...args) {
      if (this.id === 'contact') window.enquiryScrollRequests++;
      return scrollIntoView.apply(this, args);
    };
  });

  try {
    assert.equal((await page.goto(`${origin}/#contact`)).status(), 200);
    await page.getByRole('button', { name: 'Privacy choices' }).waitFor();
    await expectEnquiryHeading(page);
    await expectDocked(page);
    assert.equal(await page.evaluate(() => window.enquiryScrollRequests), 0, 'The successful native anchor needs no extra scroll');

    await page.reload();
    await expectEnquiryHeading(page);
    await expectDocked(page);
    assert.equal(await page.evaluate(() => window.enquiryScrollRequests), 0, 'Reloading at the section preserves successful native positioning');

    await page.keyboard.press('Home');
    await page.waitForFunction(() => scrollY === 0);
    assert.equal(new URL(page.url()).hash, '#contact');
    await page.reload();
    await expectEnquiryHeading(page);
    await expectDocked(page);
  } finally {
    await page.close();
  }
  console.log('PASS direct and reloaded enquiry links reach the heading with a saved analytics choice');
}

async function mobileEnquiry(browser) {
  const page = await openPage(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    await page.goto(`${origin}/#contact`);
    await expectEnquiryHeading(page);
    const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
    const start = guide.getByRole('button', { name: 'Talk To Your Guide' });
    await start.waitFor();
    const initial = await guide.boundingBox();
    assert.ok(initial.y > 0 && initial.y + initial.height > 814 && initial.y + initial.height < 844,
      'At the mobile heading, the guide is at the lower edge');
    const step = page.getByText('Step 1 of 4');
    assert.ok((await step.boundingBox()).y > 844, 'The mobile form is still below the viewport');
    await step.evaluate((element) => window.scrollBy({ top: element.getBoundingClientRect().top - innerHeight * 0.75, behavior: 'instant' }));
    await expectDocked(page);
  } finally {
    await page.close();
  }
  console.log('PASS on mobile the guide stays in the corner at the enquiry heading and docks at the form');
}

async function scrollAfterNativeArrivalBeforeHydration(browser) {
  const page = await openPage(browser);
  let releaseScripts;
  const scriptsHeld = new Promise((resolve) => { releaseScripts = resolve; });
  await page.route('**/_next/static/**/*.js*', async (route) => {
    if (new URL(route.request().url()).origin !== origin) return route.abort();
    await scriptsHeld;
    return route.continue();
  });
  try {
    assert.equal((await page.goto(`${origin}/#contact`, { waitUntil: 'commit' })).status(), 200);
    await page.waitForFunction(() => {
      const section = document.getElementById('contact');
      return section && scrollY > innerHeight && Math.abs(section.getBoundingClientRect().top) < 2;
    });
    await page.mouse.wheel(0, -850);
    const contactTop = () => page.locator('#contact').evaluate((section) => section.getBoundingClientRect().top);
    await page.waitForFunction(() => document.getElementById('contact').getBoundingClientRect().top > 700);
    releaseScripts();
    await page.getByRole('complementary', { name: 'Analytics preference' }).getByRole('button', { name: 'Decline' }).waitFor();
    await page.waitForLoadState('load');
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.ok(await contactTop() > 700, 'Hydration must preserve voluntary scrolling after native anchor arrival');
    assert.equal(new URL(page.url()).hash, '#contact');
  } finally {
    releaseScripts();
    await page.close();
  }
  console.log('PASS voluntary scrolling after native enquiry arrival survives delayed hydration');
}

async function chooseAnalyticsDuringReload(browser) {
  for (const input of ['mouse', 'keyboard']) {
    const page = await openPage(browser);
    let releaseImage;
    const imageHeld = new Promise((resolve) => { releaseImage = resolve; });
    try {
      await page.goto(`${origin}/#contact`);
      await expectEnquiryHeading(page);
      await page.reload();
      await expectEnquiryHeading(page);
      await page.keyboard.press('Home');
      await page.waitForFunction(() => scrollY === 0);
      await page.route('**/images/hero_background.webp', async (route) => {
        if (new URL(route.request().url()).origin !== origin) return route.abort();
        await imageHeld;
        return route.continue();
      });
      await page.reload({ waitUntil: 'commit' });
      const decline = page.getByRole('complementary', { name: 'Analytics preference' })
        .getByRole('button', { name: 'Decline' });
      await decline.waitFor();
      assert.notEqual(await page.evaluate(() => document.readyState), 'complete', 'The page is still loading');
      if (input === 'keyboard') {
        await decline.focus();
        await page.keyboard.press('Space');
      } else {
        await decline.click();
      }
      await page.getByRole('button', { name: 'Privacy choices' }).waitFor();
      releaseImage();
      await page.waitForLoadState('load');
      await expectEnquiryHeading(page);
      await expectDocked(page);
    } finally {
      releaseImage();
      await page.close();
    }
    console.log(`PASS ${input} analytics choice during reload preserves the enquiry destination`);
  }
}

async function samePageEnquiryAndHistory(browser) {
  const page = await openPage(browser);
  try {
    await page.goto(`${origin}/`);
    const action = page.getByRole('link', { name: 'Start Your Project' }).first();
    await action.focus();
    await page.keyboard.press('Enter');
    await expectEnquiryHeading(page);

    const name = page.locator('#contact input[name="name"]');
    await name.focus();
    await page.keyboard.type('Local Enquiry');
    await page.mouse.wheel(0, -450);
    await page.waitForFunction(() => document.getElementById('contact').getBoundingClientRect().top > 200);
    const away = await page.evaluate(() => scrollY);
    assert.equal(new URL(page.url()).hash, '#contact');
    assert.equal(await name.evaluate((element) => document.activeElement === element), true);
    assert.equal(await name.inputValue(), 'Local Enquiry');

    await page.goBack();
    await page.waitForFunction(() => !location.hash && scrollY === 0);
    await page.goForward();
    await page.waitForFunction((previous) => location.hash === '#contact' && Math.abs(scrollY - previous) < 2, away);
  } finally {
    await page.close();
  }
  console.log('PASS keyboard enquiry, voluntary scroll, form focus and native history restore');
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.HOMEPAGE_AVATAR_TEST_CHROME || undefined });
  try {
    if (process.argv.includes('--release-disabled')) {
      await freshEnquiry(browser, { releaseOff: true });
      return;
    }
    await freshEnquiry(browser);
    await freshEnquiry(browser, { delayed: true });
    await savedEnquiryAndReload(browser);
    await mobileEnquiry(browser);
    await chooseAnalyticsDuringReload(browser);
    await scrollAfterNativeArrivalBeforeHydration(browser);
    await samePageEnquiryAndHistory(browser);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
