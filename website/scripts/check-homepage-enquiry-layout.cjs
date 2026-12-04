const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = process.env.HOMEPAGE_AVATAR_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);
const releaseDisabled = process.argv.includes('--release-disabled');

async function openContact(browser, viewport) {
  const mobile = viewport.width <= 390;
  const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' });
  page.setDefaultTimeout(12_000);
  await page.route('**/*', (route) => (
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
  ));
  assert.equal((await page.goto(`${origin}/#contact`)).status(), 200);

  const contact = page.locator('#contact');
  const heading = contact.getByRole('heading', { name: "Let's Work Together", exact: true });
  await heading.waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction((element) => getComputedStyle(element).opacity === '1', await heading.elementHandle());

  const card = contact.locator('.backdrop-blur-sm').filter({ has: page.locator('form') });
  const headingBox = await heading.boundingBox();
  assert.ok(headingBox.y >= 0 && headingBox.y + headingBox.height <= viewport.height,
    'A direct link should show the contact heading');
  assert.equal(new URL(page.url()).hash, '#contact');
  if (releaseDisabled) {
    const notice = page.getByRole('complementary', { name: 'Analytics preference' });
    await notice.getByRole('button', { name: 'Decline' }).click();
    await page.getByRole('button', { name: 'Privacy choices' }).waitFor();
  }
  return { page, contact, headingBox, card };
}

async function expectDesktopAlignment(browser, viewport) {
  const { page, headingBox, card } = await openContact(browser, viewport);
  try {
    const cardBox = await card.boundingBox();
    assert.equal(cardBox.y, headingBox.y, 'The enquiry card should start at the contact heading');
    assert.ok(cardBox.x >= headingBox.x + headingBox.width, 'The card should be in the right column');
    const nameBox = await card.getByPlaceholder('John Smith').boundingBox();
    assert.ok(cardBox.width >= 560 && nameBox.x - cardBox.x >= 32,
      'The enquiry card keeps its desktop width and field padding');
    if (releaseDisabled) await advanceEnquiry(card);
    console.log(`PASS ${viewport.width}×${viewport.height}: the heading and card start at ${cardBox.y}px`);
  } finally {
    await page.close();
  }
}

async function advanceEnquiry(card) {
  const name = card.getByPlaceholder('John Smith');
  await name.click();
  await name.fill('Local Browser Check');
  const next = card.getByRole('button', { name: 'Continue' });
  await next.click();
  await card.getByText('Step 2 of 4', { exact: true }).waitFor();
  const email = card.getByPlaceholder('john@example.com');
  assert.equal(await email.evaluate((element) => document.activeElement === element), true);
  await email.fill('local-browser@example.test');
  await card.locator('form button').first().click();
  assert.equal(await name.inputValue(), 'Local Browser Check');
  await next.click();
  assert.equal(await email.inputValue(), 'local-browser@example.test');
  await next.click();
  await card.getByRole('button', { name: 'Web Design', exact: true }).click();
  await next.click();
  await card.getByText('Step 4 of 4', { exact: true }).waitFor();
  await card.getByPlaceholder('Tell us about your project, goals, and timeline...').fill('Local browser check');
}

async function expectStackedEnquiry(browser, viewport) {
  const { page, contact, headingBox, card } = await openContact(browser, viewport);
  try {
    const infoBox = await contact.getByText('Areas We Serve', { exact: true }).boundingBox();
    const cardBox = await card.boundingBox();
    assert.ok(headingBox.y + headingBox.height <= infoBox.y && infoBox.y + infoBox.height <= cardBox.y,
      'The contact information should appear between the heading and the enquiry card');
    assert.ok(cardBox.x >= 0 && cardBox.x + cardBox.width <= viewport.width);

    const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
    if (releaseDisabled) {
      assert.equal(await guide.count(), 0);
    } else {
      const step = card.getByText('Step 1 of 4', { exact: true });
      await guide.getByRole('button', { name: 'Talk To Your Guide' }).waitFor();
      await step.evaluate((element) => window.scrollBy({
        top: element.getBoundingClientRect().top - innerHeight * 0.6,
        behavior: 'instant',
      }));
      await page.waitForFunction(({ avatar, formCard, progress }) => {
        const guideBox = avatar.getBoundingClientRect();
        return formCard.getBoundingClientRect().top <= guideBox.top &&
          guideBox.bottom <= progress.getBoundingClientRect().top;
      }, { avatar: await guide.elementHandle(), formCard: await card.elementHandle(), progress: await step.elementHandle() });
    }

    await advanceEnquiry(card);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true,
      'The page should fit the viewport through enquiry steps');
    console.log(`PASS ${viewport.width}×${viewport.height}: the stacked enquiry stays in order and retains input`);
  } finally {
    await page.close();
  }
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.HOMEPAGE_AVATAR_TEST_CHROME || undefined });
  try {
    await expectDesktopAlignment(browser, { width: 1280, height: 800 });
    await expectDesktopAlignment(browser, { width: 1440, height: 900 });
    for (const [width, height] of [[320, 568], [390, 844], [600, 450], [720, 450]]) {
      await expectStackedEnquiry(browser, { width, height });
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
