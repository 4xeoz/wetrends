const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = process.env.HOMEPAGE_AVATAR_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);

async function openContact(browser, viewport) {
  const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
  page.setDefaultTimeout(12_000);
  await page.route('**/*', (route) => (
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
  ));
  assert.equal((await page.goto(`${origin}/#contact`)).status(), 200);

  const contact = page.locator('#contact');
  const heading = contact.getByRole('heading', { name: "Let's Work Together", exact: true });
  await heading.waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction((element) => {
    return getComputedStyle(element).opacity === '1' && getComputedStyle(element.parentElement).opacity === '1';
  }, await heading.elementHandle());

  const card = contact.locator('.backdrop-blur-sm').filter({ has: page.getByText('Step 1 of 4', { exact: true }) });
  return { page, heading, card };
}

async function expectDesktopAlignment(browser, viewport) {
  const { page, heading, card } = await openContact(browser, viewport);
  try {
    const headingBox = await heading.boundingBox();
    const cardBox = await card.boundingBox();
    assert.ok(headingBox.y >= 0 && headingBox.y + headingBox.height <= viewport.height,
      'A direct link should show the contact heading');
    assert.equal(cardBox.y, headingBox.y, 'The enquiry card should start at the contact heading');
    assert.ok(cardBox.x >= headingBox.x + headingBox.width, 'The card should be in the right column');
    console.log(`PASS ${viewport.width}×${viewport.height}: the heading and card start at ${cardBox.y}px`);
  } finally {
    await page.close();
  }
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.HOMEPAGE_AVATAR_TEST_CHROME || undefined });
  try {
    await expectDesktopAlignment(browser, { width: 1280, height: 800 });
    await expectDesktopAlignment(browser, { width: 1440, height: 900 });
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
