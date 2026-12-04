const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = process.env.HOMEPAGE_AVATAR_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);

async function openHomepage(browser, options) {
  const storageState = process.argv.includes('--saved-preference') ? {
    cookies: [],
    origins: [{ origin, localStorage: [{ name: 'wetrends_analytics_consent', value: 'denied' }] }],
  } : undefined;
  const page = await browser.newPage({ ...options, storageState });
  await page.route('**/*', (route) => {
    const target = new URL(route.request().url());
    return target.origin === origin ? route.continue() : route.abort();
  });
  await page.addInitScript(() => {
    const intro = window.homepageIntro = { frames: [], navigation: performance.getEntriesByType('navigation')[0]?.type };
    const box = ({ left, right, top, bottom }) => ({ left, right, top, bottom, center: (left + right) / 2 });
    const overlaps = (a, b) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
    const text = (element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range;
    };
    const sample = (now) => {
      const headline = document.querySelector('main h1');
      const description = headline?.parentElement.querySelector('p');
      const action = [...(headline?.parentElement.querySelectorAll('a') ?? [])]
        .find((link) => link.textContent.trim() === 'Start Your Project');
      const guide = document.querySelector('section[aria-label="WeTrends AI guide"]');
      if (headline?.children.length && description && action && guide) {
        const first = intro.frames[0]?.time ?? now;
        const title = [...headline.children].map((line) => box(text(line).getBoundingClientRect()));
        const copy = box(description.getBoundingClientRect());
        const textLines = [...text(description).getClientRects()];
        const cta = box(action.getBoundingClientRect());
        const preview = box(guide.getBoundingClientRect());
        const style = getComputedStyle(guide);
        const opacity = style.visibility === 'visible' ? Number(style.opacity) : 0;
        intro.frames.push({
          time: now,
          elapsed: Math.round(now - first),
          width: document.documentElement.clientWidth,
          title, copy, cta, preview, opacity,
          covered: opacity > .01 && [...title, ...textLines, cta].some((part) => overlaps(part, preview)),
          canClick: action.contains(document.elementFromPoint(cta.center, (cta.top + cta.bottom) / 2)),
        });
      }
      if (!intro.frames.length || intro.frames.at(-1).elapsed < 3_600) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  assert.equal((await page.goto(origin, { waitUntil: 'commit' })).status(), 200);
  return page;
}

async function expectDesktopIntro(page, navigation) {
  await page.waitForFunction(() => window.homepageIntro?.frames.at(-1)?.elapsed >= 3_600, null, { timeout: 20_000 });
  const { frames, navigation: actualNavigation } = await page.evaluate(() => window.homepageIntro);
  assert.equal(actualNavigation, navigation);
  const first = frames[0];
  const final = frames.at(-1);
  const near = (actual, expected, tolerance, message) => {
    assert.ok(Math.abs(actual - expected) <= tolerance, `${message}. Got ${actual}, expected ${expected} ± ${tolerance}`);
  };
  const label = `${first.width}px ${navigation}`;

  for (const part of [...first.title, first.copy, first.cta]) {
    near(part.center, first.width / 2, 5, `${label} copy is centred on the first frame`);
  }
  assert.equal(first.opacity, 0, `${label} preview is hidden on the first frame`);
  const move = frames.find((frame) => first.cta.center - frame.cta.center > .5);
  assert.ok(move, `${label} CTA moves with the copy`);
  near(move.elapsed, 1_750, 220, `${label} copy holds before moving`);
  for (const [part, center] of [
    [(frame) => frame.title[0], first.title[0].center],
    [(frame) => frame.copy, first.copy.center],
  ]) {
    const start = frames.find((frame) => center - part(frame).center > .5);
    assert.ok(start, `${label} headline and description move with the CTA`);
    near(start.elapsed, move.elapsed, 110, `${label} copy starts moving together`);
  }
  const fade = frames.find((frame) => frame.opacity > .01);
  assert.ok(fade, `${label} preview fades into view`);
  near(fade.elapsed - move.elapsed, 650, 170, `${label} preview follows the move`);
  const settled = frames.find((frame) => Math.abs(final.cta.center - frame.cta.center) < .25);
  assert.ok(settled, `${label} copy settles`);
  near(settled.elapsed - move.elapsed, 1_200, 180, `${label} copy moves over the selected duration`);
  assert.ok(frames.filter((frame) => frame.elapsed > move.elapsed && frame.elapsed < settled.elapsed).length >= 10,
    `${label} the browser samples the moving copy`);
  const covered = frames.find((frame) => frame.covered);
  assert.equal(covered, undefined, `${label} the copy and CTA stay clear of the visible preview: ${JSON.stringify(covered)}`);
  const blocked = frames.find((frame) => !frame.canClick);
  assert.equal(blocked, undefined, `${label} the CTA stays clickable: ${JSON.stringify(blocked)}`);
  assert.equal(final.opacity, 1, `${label} preview finishes fading in`);
  assert.ok(
    final.title.every((line) => Math.abs(line.left - final.cta.left) < 5) && Math.abs(final.copy.left - final.cta.left) < 5,
    `${label} the copy and CTA finish in the same left column`,
  );
  console.log(`PASS ${label}: move ${move.elapsed}ms, fade ${fade.elapsed}ms, settled ${settled.elapsed}ms, ${frames.length} sampled frames`);
}

async function activateMovingEnquiry(browser, input) {
  const page = await openHomepage(browser, { viewport: { width: 1440, height: 900 } });
  const hero = page.locator('main section').filter({ has: page.getByRole('heading', { level: 1 }) });
  const action = hero.getByRole('link', { name: 'Start Your Project', exact: true });
  await action.waitFor();
  const actionHasFocus = () => action.evaluate((link) => document.activeElement === link);
  if (input === 'keyboard') {
    for (let step = 0; step < 30 && !(await actionHasFocus()); step++) {
      await page.keyboard.press('Tab');
    }
    assert.ok(await actionHasFocus(), 'Tab reaches the enquiry action');
  }

  await page.waitForFunction(() => {
    const frames = window.homepageIntro.frames;
    const now = frames.at(-1);
    return now?.elapsed >= 2_200 && now.elapsed < 2_750 && frames[0].cta.center - now.cta.center > 20;
  }, null, { timeout: 6_000 });
  const destination = page.waitForURL(`${origin}/#contact`, { timeout: 5_000 });
  if (input === 'keyboard') {
    assert.ok(await actionHasFocus(), 'The moving enquiry action keeps keyboard focus');
    await page.keyboard.press('Enter');
  } else {
    const { x, y, width, height } = await action.boundingBox();
    await page.mouse.click(x + width / 2, y + height / 2);
  }
  await destination;
  await page.close();
  console.log(`PASS ${input} opens the enquiry link while the CTA moves`);
}

async function expectImmediateOrStackedLayout(browser, mobile, reducedMotion) {
  const page = await openHomepage(browser, {
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion,
  });
  const reduced = reducedMotion === 'reduce';
  const elapsed = reduced ? 350 : 3_600;
  await page.waitForFunction((elapsed) => window.homepageIntro.frames.at(-1)?.elapsed >= elapsed, elapsed, { timeout: 20_000 });
  const frames = await page.evaluate(() => window.homepageIntro.frames);
  const first = frames[0];
  const final = frames.at(-1);
  if (mobile) {
    assert.ok(Math.abs(first.cta.center - first.width / 2) < 5, 'Mobile opens with the copy centred');
    assert.ok(
      frames.every(({ title, copy, cta, preview, opacity, width }) =>
        title.at(-1).bottom <= copy.top && copy.bottom <= cta.top
        && (!opacity || (preview.top >= cta.bottom && preview.left >= 0 && preview.right <= width))),
      'Mobile keeps the headline, description, CTA and preview in reading order',
    );
  } else {
    assert.ok(
      Math.abs(first.title[0].left - first.copy.left) < 2 && Math.abs(first.cta.left - first.copy.left) < 2
      && first.preview.left > first.copy.right,
      'Reduced motion opens with copy left and preview right on desktop',
    );
  }
  if (reduced) {
    assert.equal(first.opacity, 1, 'Reduced motion shows the preview immediately');
    assert.ok(frames.every(({ cta, opacity }) => Math.abs(cta.center - first.cta.center) < 2 && opacity === 1),
      'Reduced motion keeps the copy and preview in the settled layout');
  } else {
    assert.equal(first.opacity, 0, 'Mobile preview is hidden on the first frame');
    assert.equal(final.opacity, 1, 'Mobile preview finishes fading in');
  }
  assert.equal(final.canClick, true, 'The enquiry action is usable in the settled layout');
  if (reduced && !mobile) {
    // Change the system preference before the visitor has focused or used the guide.
    await page.getByRole('button', { name: 'Talk To Your Guide', exact: true }).waitFor();
    const beforeChange = await page.evaluate(() => window.homepageIntro.frames.at(-1).time);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.waitForFunction((time) => window.homepageIntro.frames.at(-1).time > time + 200, beforeChange);
    const afterChange = await page.evaluate((time) =>
      window.homepageIntro.frames.filter((frame) => frame.time > time), beforeChange);
    assert.ok(afterChange.every(({ cta, opacity }) => Math.abs(cta.center - final.cta.center) < 2 && opacity === 1),
      'Changing the motion preference keeps the visible guide and copy in place');
    console.log('PASS changing the system motion preference preserves the settled intro');
  }
  await page.close();
  console.log(`PASS ${mobile ? 'mobile' : 'desktop'} ${reducedMotion} layout`);
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.HOMEPAGE_AVATAR_TEST_CHROME || undefined });
  try {
    await expectImmediateOrStackedLayout(browser, false, 'reduce');
    for (const width of [1024, 1495]) {
      const page = await openHomepage(browser, { viewport: { width, height: 963 }, reducedMotion: 'no-preference' });
      await expectDesktopIntro(page, 'navigate');
      await page.reload({ waitUntil: 'commit' });
      await expectDesktopIntro(page, 'reload');
      await page.close();
    }
    await activateMovingEnquiry(browser, 'pointer');
    await activateMovingEnquiry(browser, 'keyboard');
    await expectImmediateOrStackedLayout(browser, true, 'no-preference');
    await expectImmediateOrStackedLayout(browser, true, 'reduce');
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
