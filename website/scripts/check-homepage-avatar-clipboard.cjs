const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { expect } = require('playwright/test');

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

async function checkHeroClipboardExpansion(browser) {
  for (const { firstVisit = false, ...viewport } of [
    { width: 1440, height: 900 }, { width: 1200, height: 900 }, { width: 1199, height: 900 },
    { width: 320, height: 900, firstVisit: true }, { width: 390, height: 900, firstVisit: true },
    { width: 390, height: 844 }, { width: 320, height: 568 },
  ]) {
    const mobile = viewport.width < 1024;
    const sideways = viewport.width >= 1200;
    const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' });
    try {
      await page.route('**/*', (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      await page.addInitScript(installClipboardSubstitute);
      await page.goto(origin);
      const analytics = page.getByRole('complementary', { name: 'Analytics preference' });
      await analytics.waitFor();
      if (!firstVisit) await analytics.getByRole('button', { name: 'Decline', exact: true }).click();
      const heading = page.getByRole('heading', { level: 1 });
      const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
      const close = guide.getByRole('button', { name: 'Close voice guide' });
      const player = guide.locator('video');
      await guide.getByRole('button', { name: 'Talk To Your Guide', exact: true }).click();
      await guide.getByText('Ready. Ask a question in English.').waitFor();
      await page.evaluate(async () => {
        await document.fonts.ready;
        window.scrollTo({ top: 0, behavior: 'instant' });
      });
      await page.waitForFunction(() => document.querySelector('[aria-label="WeTrends AI guide"]').dataset.avatarPlacement === 'hero' && scrollY === 0);
      await close.evaluate((button) => button.focus({ preventScroll: true }));
      const documentElement = await page.locator('html').elementHandle();
      const visiblePlayer = await player.elementHandle();
      const closeButton = await close.elementHandle();
      // On a short screen the start click can briefly scroll the player into the corner.
      // Compare against the fully laid-out Hero control after that return.
      await page.waitForFunction(({ video, button }) => {
        const avatar = video.getBoundingClientRect();
        const control = button.getBoundingClientRect();
        return control.width === control.height && Math.abs(avatar.bottom - control.bottom - 10) < 1;
      }, { video: visiblePlayer, button: closeButton });
      const elements = [await heading.elementHandle(), visiblePlayer, closeButton];
      const bounds = () => page.evaluate((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()), elements);
      const before = await bounds();
      const beforeServices = await page.locator('#subhero').boundingBox();

      const result = await page.evaluate(() => window.clipboardJourney.ask({
        correlationId: 'expand-clipboard-in-hero',
        query: 'Do you design websites for education clients, and what web design services do you offer?',
        candidateResourceIds: ['case:nopeca', 'service:web-design'],
      }));
      assert.match(result, /Nopeca/);
      const clipboard = guide.getByRole('region', { name: 'Resources' });
      await clipboard.waitFor();
      assert.doesNotMatch(await guide.innerText(), /\bClipboard\b/i);
      await page.waitForFunction(({ titleX, sideways }) => {
        const nextTitleX = document.querySelector('h1').getBoundingClientRect().left;
        return sideways ? nextTitleX < titleX - 4 : Math.abs(nextTitleX - titleX) < 2;
      }, { titleX: before[0].x, sideways });
      // Lay out inherited heading styles before comparing the painted columns.
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

      const after = await bounds();
      const panel = await clipboard.boundingBox();
      const [title, avatar] = after;
      if (!sideways) {
        for (const [index, label] of ['Hero heading', 'Avatar player', 'Close voice guide'].entries()) {
          for (const coordinate of ['x', 'y', 'width', 'height']) {
            assert.ok(Math.abs(after[index][coordinate] - before[index][coordinate]) < 2,
              `${label} stays in place at ${viewport.width}px: ${JSON.stringify({ before: before[index], after: after[index] })}`);
          }
        }
        assert.ok(panel.y >= avatar.y + avatar.height && Math.abs(panel.x - avatar.x) < 3, 'Narrow Clipboard attaches below');
        const hide = await guide.getByRole('button', { name: 'Hide resources' }).boundingBox();
        assert.ok(hide.y - (avatar.y + avatar.height) <= 6 && panel.y - (hide.y + hide.height) <= 6,
          'Clipboard and its controls continue directly from the Avatar frame');
      } else {
        assert.ok(avatar.x < before[1].x - 100, 'Avatar moves left to give Clipboard room');
        assert.ok(Math.abs(avatar.x + avatar.width / 2 - viewport.width / 2) < 30, 'Avatar is centred');
        assert.ok(title.x < before[0].x - 4 && title.width < before[0].width,
          `Hero heading moves left and narrows: ${JSON.stringify({ before: before[0], after: title })}`);
        assert.ok(title.x + title.width < avatar.x - 12,
          `The three columns leave room to read the complete heading: ${JSON.stringify({ title, avatar })}`);
        assert.ok(Math.abs(panel.x - (avatar.x + avatar.width)) < 3 && Math.abs(panel.y - avatar.y) < 3,
          `Clipboard attaches to the right of the Avatar: ${JSON.stringify({ panel, avatar })}`);
        assert.ok(Math.abs((await page.locator('#subhero').boundingBox()).y - beforeServices.y) < 2,
          'Horizontal Clipboard does not reserve space beneath the Hero');
        const cards = clipboard.getByRole('link');
        const [firstCard, secondCard] = await Promise.all([cards.first().boundingBox(), cards.last().boundingBox()]);
        assert.ok(secondCard.y > firstCard.y + firstCard.height, 'Resource Cards stack vertically');
      }
      assert.equal(await page.evaluate((root) => document.documentElement === root && scrollY === 0, documentElement), true,
        'Opening Clipboard preserves the current document and scroll position');
      assert.equal(await player.evaluate((video, original) => video === original, visiblePlayer), true);
      assert.equal(await close.evaluate((button) => document.activeElement === button), true);
      const nopeca = clipboard.getByRole('link', { name: /Nopeca/ });
      const webDesign = clipboard.getByRole('link', { name: /Web Design/ });
      if (firstVisit) {
        const hide = guide.getByRole('button', { name: 'Hide resources' });
        for (const control of [hide, nopeca]) {
          const hit = await control.evaluate((element) => {
            const { x, y, width, height } = element.getBoundingClientRect();
            const target = document.elementFromPoint(x + width / 2, y + height / 2);
            const cover = target?.closest('[aria-label]');
            return {
              reachable: element.contains(target),
              control: { x, y, width, height },
              target: cover?.getAttribute('aria-label'),
              targetTop: cover?.getBoundingClientRect().top,
            };
          });
          assert.ok(hit.reachable, `${control} is reachable before analytics choice at ${viewport.width}px: ${JSON.stringify(hit)}`);
        }
        await hide.tap();
        await guide.getByRole('button', { name: 'Show resources' }).tap();
      }
      await close.click({ trial: true, timeout: 5_000 });
      await nopeca.click({ trial: true, timeout: 5_000 });
      await webDesign.click({ trial: true, timeout: 5_000 });
      await close.click();
      await guide.getByText('Voice conversation ended.').waitFor();
    } finally {
      await page.close();
    }
  }
  console.log('PASS Clipboard opens beside the centred Avatar on desktop and beneath it on narrow screens');
}

async function checkHeroClipboardMotion(browser) {
  for (const width of [1440, 390]) {
    const desktop = width > 1000;
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'no-preference' });
    try {
      let starts = 0;
      page.on('request', (request) => {
        if (request.url() === `${origin}/api/homepage-avatar/session/` && request.method() === 'POST') starts += 1;
      });
      await page.route('**/*', (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      await page.addInitScript(installClipboardSubstitute);
      await page.goto(origin);
      const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
      const clipboard = guide.getByRole('region', { name: 'Resources' });
      const show = guide.getByRole('button', { name: 'Show resources' });
      const hide = guide.getByRole('button', { name: 'Hide resources' });
      const composer = guide.getByRole('textbox', { name: 'Type a question' });
      const close = guide.getByRole('button', { name: 'Close voice guide' });
      await guide.getByRole('button', { name: 'Talk To Your Guide' }).click();
      await guide.getByText('Ready. Ask a question in English.').waitFor();
      await page.evaluate(() => document.fonts.ready);
      const player = await guide.locator('video').elementHandle();
      await composer.fill('Draft survives Clipboard motion');
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.waitForFunction(() => document.querySelector('[aria-label="WeTrends AI guide"]').dataset.avatarPlacement === 'hero' && scrollY === 0);
      await page.evaluate(() => {
        const guide = document.querySelector('[aria-label="WeTrends AI guide"]');
        const title = document.querySelector('h1');
        const action = title.parentElement.querySelector('a');
        const video = guide.querySelector('video');
        const samples = [];
        let observed;
        let visible;
        const observer = new IntersectionObserver(([entry]) => {
          visible = entry.intersectionRect.toJSON();
        }, { threshold: Array.from({ length: 101 }, (_, index) => index / 100) });
        function sample() {
          const panel = guide.querySelector('[aria-label="Resources"]');
          if (panel && panel !== observed) {
            observed = panel;
            observer.observe(panel);
          }
          const media = video.getBoundingClientRect();
          const heading = title.getBoundingClientRect();
          samples.push({
            time: performance.now(), avatarX: media.x, avatarY: media.y, scrollY,
            copyX: action.getBoundingClientRect().x, titleX: heading.x, titleY: heading.y, titleWidth: heading.width,
            panel: visible, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          });
          requestAnimationFrame(sample);
        }
        window.clipboardFrames = samples;
        sample();
      });
      assert.match(await page.evaluate(() => window.clipboardJourney.ask({
        correlationId: 'animate-new-resource-cards',
        query: 'Do you design websites for education clients, and what web design services do you offer?',
        candidateResourceIds: ['case:nopeca', 'service:web-design'],
      })), /Nopeca/);
      await clipboard.getByRole('link', { name: /Nopeca/ }).waitFor();
      await page.getByRole('button', { name: 'Decline', exact: true }).evaluate((button) => button.click());
      await page.waitForFunction((horizontal) => {
        const { avatarX, panel } = window.clipboardFrames.at(-1);
        return horizontal ? avatarX < 513 && panel?.width > 380 : panel?.height > 120;
      }, desktop, { timeout: 4_000 });
      assert.equal(await composer.inputValue(), 'Draft survives Clipboard motion');
      const opening = await page.evaluate(() => [...window.clipboardFrames]);
      const start = opening[0];
      const open = opening.at(-1);
      const overflow = opening.filter((sample) => sample.overflow > 1);
      assert.deepEqual(overflow, [], `No page overflow during ${width}px opening`);
      const mid = opening.filter((sample) => desktop
        ? sample.avatarX > open.avatarX + 20 && sample.avatarX < start.avatarX - 20
        : sample.panel?.height > 8 && sample.panel.height < 110);
      assert.ok(mid.length >= 4, `Clipboard passes through intermediate frames at ${width}px`);
      const verticalShift = Math.max(...opening.map((sample) => Math.abs(sample.avatarY - start.avatarY)));
      assert.ok(verticalShift < 4,
        `Opening Clipboard and selecting analytics keep the Avatar vertically stable at ${width}px: ${JSON.stringify({ start, shifted: opening.find((sample) => Math.abs(sample.avatarY - start.avatarY) === verticalShift) })}`);
      if (desktop) {
        for (const sample of mid) {
          const progress = (sample.avatarX - start.avatarX) / (open.avatarX - start.avatarX);
          const copyProgress = (sample.copyX - start.copyX) / (open.copyX - start.copyX);
          const headingProgress = (sample.titleWidth - start.titleWidth) / (open.titleWidth - start.titleWidth);
          assert.ok(Math.abs(copyProgress - progress) < .16 && Math.abs(headingProgress - progress) < .16,
            `Avatar, headline and CTA move together: ${JSON.stringify({ sample, progress, copyProgress, headingProgress })}`);
        }
        await clipboard.getByRole('link', { name: /Nopeca/ }).focus();
        assert.match(await page.evaluate(() => window.clipboardJourney.ask({
          correlationId: 'replace-open-resource-cards',
          query: 'Can you explain your brand identity and logo design services?',
          candidateResourceIds: ['service:brand-identity'],
        })), /Brand Identity/i);
        await clipboard.getByRole('link', { name: /Brand Identity/ }).waitFor();
        const refreshedPlayer = await guide.locator('video').boundingBox();
        assert.ok(Math.abs(refreshedPlayer.x - open.avatarX) < 2, 'New cards update the open Clipboard in place');
        assert.equal(await close.evaluate((button) => document.activeElement === button), true,
          'Replacing the focused card returns focus to a usable control');
      }

      await hide.focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(({ horizontal, from, to }) => {
        const { avatarX, panel } = window.clipboardFrames.at(-1);
        const progress = horizontal ? (avatarX - from) / (to - from) : 1 - panel?.height / from;
        return progress > .2 && progress < .7;
      }, desktop ? { horizontal: true, from: open.avatarX, to: start.avatarX } : { horizontal: false, from: open.panel.height }, { timeout: 3_000 });
      const reversingFrom = await page.evaluate(() => window.clipboardFrames.length - 1);
      await page.keyboard.press('Enter');
      await hide.waitFor();
      assert.equal(await hide.evaluate((button) => document.activeElement === button), true);
      await page.waitForFunction((horizontal) => {
        const { avatarX, panel } = window.clipboardFrames.at(-1);
        return horizontal ? avatarX < 513 && panel?.width > 380 : panel?.height > 120;
      }, desktop, { timeout: 4_000 });
      const reversal = await page.evaluate((from) => window.clipboardFrames.slice(from), reversingFrom);
      const position = ({ avatarX, panel }) => desktop ? avatarX : panel?.height ?? 0;
      const distance = desktop ? start.avatarX - open.avatarX : open.panel.height;
      assert.ok(reversal.slice(1).every((frame, index) => Math.abs(position(frame) - position(reversal[index])) < distance / 3),
        `Reversing at ${width}px continues from the displayed position without jumping to an endpoint`);
      assert.ok(reversal.every((frame) => frame.overflow <= 1), `No page overflow while reversing at ${width}px`);
      await hide.press('Enter');
      await show.waitFor();
      await page.waitForFunction(({ x, horizontal }) => {
        const { avatarX, panel } = window.clipboardFrames.at(-1);
        const revealed = horizontal ? panel?.width : panel?.height;
        return (revealed ?? 0) < 5 && (!horizontal || Math.abs(avatarX - x) < 2);
      }, { x: start.avatarX, horizontal: desktop }, { timeout: 4_000 });
      if (!desktop) {
        const frames = await page.evaluate(() => window.clipboardFrames);
        const shifted = frames.find((sample) => ['avatarX', 'avatarY', 'titleX', 'titleY'].some((coordinate) =>
          Math.abs(sample[coordinate] - start[coordinate]) >= 4));
        assert.equal(shifted, undefined,
          `The narrow Hero title and Avatar stay in place while Clipboard opens and closes: ${JSON.stringify({ start, shifted })}`);
      }
      assert.equal(await show.evaluate((button) => document.activeElement === button), true);
      assert.equal(await guide.locator('video').evaluate((video, original) => video === original, player), true);
      assert.equal(await composer.inputValue(), 'Draft survives Clipboard motion');
      assert.equal(starts, 1);
      await close.click();
    } finally {
      await page.close();
    }
  }
  console.log('PASS Clipboard moves continuously in both directions and reverses mid-motion at wide and narrow widths');
}

async function checkDockWithOpenClipboard(browser) {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
    const mobile = viewport.width < 1024;
    const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, reducedMotion: 'no-preference' });
    try {
      await page.route('**/*', (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      await page.addInitScript(installClipboardSubstitute);
      await page.goto(origin);
      const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
      const clipboard = guide.getByRole('region', { name: 'Resources' });
      const close = guide.getByRole('button', { name: 'Close voice guide' });
      const step = page.getByText('Step 1 of 4', { exact: true });
      await page.getByRole('button', { name: 'Decline', exact: true }).click();
      await guide.getByRole('button', { name: 'Talk To Your Guide' }).click();
      await guide.getByText('Ready. Ask a question in English.').waitFor();
      const player = await guide.locator('video').elementHandle();
      await scrollToServices(page);
      await close.evaluate((button) => button.focus({ preventScroll: true }));
      await page.evaluate(() => window.clipboardJourney.ask({
        correlationId: 'open-clipboard-before-dock',
        query: 'Do you design websites for education clients, and what web design services do you offer?',
        candidateResourceIds: ['case:nopeca', 'service:web-design'],
      }));
      assert.equal(await clipboard.getByRole('link').count(), 2);
      await expectCornerClipboard(page, guide, clipboard, close, mobile ? 'above' : 'left');

      const scrollBy = (top) => page.evaluate(async (delta) => {
        window.scrollBy({ top: delta, behavior: 'instant' });
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }, top);
      const isFloating = () => guide.evaluate((panel) => getComputedStyle(panel).position === 'fixed');
      const position = () => page.evaluate(() => scrollY);
      const bounds = () => close.evaluate((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return {
          y,
          reachable: y >= 0 && y + height <= innerHeight &&
            button.contains(document.elementFromPoint(x + width / 2, y + height / 2)),
          focused: document.activeElement === button,
        };
      });
      await scrollBy(await page.locator('#contact').evaluate((element) => element.getBoundingClientRect().top - innerHeight));
      let floating = await position();
      assert.equal(await isFloating(), true);
      await scrollBy(await step.evaluate((element) => element.getBoundingClientRect().top - innerHeight * 0.25));
      let docked = await position();
      assert.equal(await isFloating(), false);
      const stepTop = await step.evaluate((element) => element.parentElement.getBoundingClientRect().top);
      const dockedPanel = await guide.boundingBox();
      assert.ok(stepTop >= dockedPanel.y + dockedPanel.height && stepTop - dockedPanel.y - dockedPanel.height <= 28,
        `Open Clipboard and guide fit above the form steps at ${viewport.width}px`);

      // Find adjacent scroll positions on either side of the handoff without prescribing its threshold.
      while (docked - floating > 4) {
        const mid = Math.round((docked + floating) / 2);
        await scrollBy(mid - await position());
        if (await isFloating()) floating = mid;
        else docked = mid;
      }
      await scrollBy(floating - await position());
      const before = await bounds();
      await scrollBy(docked - await position());
      const after = await bounds();
      assert.ok(before.reachable && after.reachable && before.focused && after.focused,
        `Close stays focused and clickable through docking at ${viewport.width}px: ${JSON.stringify({ before, after })}`);
      assert.ok(Math.abs(before.y - after.y) < 16,
        `Close follows the scroll to the dock at ${viewport.width}px: ${JSON.stringify({ before, after })}`);
      await scrollBy(floating - await position());
      const reversed = await bounds();
      assert.ok(reversed.reachable && reversed.focused && Math.abs(reversed.y - before.y) < 2,
        `Close retraces the same path on reverse scroll at ${viewport.width}px`);
      await scrollBy(-await position());
      await page.waitForFunction(() => document.querySelector('[aria-label="WeTrends AI guide"]').dataset.avatarPlacement === 'hero');
      const [avatar, cards] = await Promise.all([guide.locator('video').boundingBox(), clipboard.boundingBox()]);
      assert.ok(mobile ? cards.y >= avatar.y + avatar.height : Math.abs(cards.x - avatar.x - avatar.width) < 3,
        'The same Clipboard returns to its attached Hero layout');
      assert.equal(await clipboard.getByRole('link', { name: /Nopeca/ }).count(), 1);
      assert.equal(await guide.locator('video').evaluate((video, original) => video === original, player), true);
      await page.keyboard.press('Enter');
      await guide.getByText('Voice conversation ended.').waitFor();
    } finally {
      await page.close();
    }
  }
  console.log('PASS open Clipboard fits above the form steps and keeps Close clickable through docking in both directions on desktop and mobile');
}

async function openResourceTab(page, pathname, activate) {
  const [tab] = await Promise.all([
    page.context().waitForEvent('page', { timeout: 8_000 }),
    activate(),
  ]);
  await tab.waitForURL(`${origin}${pathname}`, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  assert.equal(await tab.evaluate(() => window.opener), null);
  assert.equal(page.context().pages().length, 2);
  await tab.bringToFront();
  await page.bringToFront();
  return tab;
}

async function checkResourceLinks(browser) {
  for (const mobile of [false, true]) {
    const context = await browser.newContext({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce',
    });
    try {
      await context.route('**/*', (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      const page = await context.newPage();
      await page.addInitScript(installClipboardSubstitute);
      let voiceStarts = 0;
      page.on('request', (request) => {
        if (request.url() === `${origin}/api/homepage-avatar/session/` && request.method() === 'POST') voiceStarts += 1;
      });
      await page.goto(origin);
      await page.getByRole('button', { name: 'Decline', exact: true }).click();
      const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
      const clipboard = guide.getByRole('region', { name: 'Resources' });
      const close = guide.getByRole('button', { name: 'Close voice guide' });
      await guide.getByRole('button', { name: 'Talk To Your Guide' }).click();
      await guide.getByText('Ready. Ask a question in English.').waitFor();
      const ask = (correlationId, query, candidateResourceIds) => page.evaluate(
        (call) => window.clipboardJourney.ask(call), { correlationId, query, candidateResourceIds },
      );

      if (mobile) {
        await ask('photoshoots-link', 'Can you take individual headshots and a group photo for our team?', ['public:photoshoots']);
        const photoshoots = clipboard.getByRole('link', { name: /Photoshoots/ });
        const photoshootsTab = await openResourceTab(page, '/photoshoots/', () => photoshoots.tap());
        await photoshootsTab.close();
        await expect(photoshoots).toHaveAccessibleDescription('Opens in a new tab');
        await close.waitFor();
        continue;
      }

      const captions = guide.getByRole('region', { name: 'Live captions' });
      const composer = guide.getByRole('textbox', { name: 'Type a question' });
      const resources = guide.getByRole('button', { name: 'Hide resources' });
      const nopeca = clipboard.getByRole('link', { name: /Nopeca/ });
      const webDesign = clipboard.getByRole('link', { name: /Web Design/ });
      const caption = 'Nopeca is an education website case study.';
      const draft = 'Do you offer photography and video for a corporate conference?';
      await ask('education-links', 'Do you design websites for education clients, and what web design services do you offer?',
        ['case:nopeca', 'service:web-design']);
      await page.evaluate((content) => {
        window.clipboardJourney.caption({
          role: 'user', id: 'education-question', correlationId: 'education-links', content: 'What can you show me?',
        });
        window.clipboardJourney.caption({
          role: 'persona', id: 'education-reply', correlationId: 'education-links', content,
        });
      }, caption);
      await captions.getByText(caption, { exact: true }).waitFor();
      await composer.fill(draft);
      const documentElement = await page.locator('html').elementHandle();
      const player = await guide.locator('video').elementHandle();
      const sessionId = await page.evaluate(() => window.clipboardJourney.sessionId);

      const openNopeca = async (placement) => {
        await expect(guide).toHaveAttribute('data-avatar-placement', placement);
        await nopeca.scrollIntoViewIfNeeded();
        const y = await page.evaluate(() => scrollY);
        const tab = await openResourceTab(page, '/case-studies/nopeca/', () => nopeca.click());
        assert.equal(page.url(), `${origin}/`);
        assert.equal(await page.evaluate((root) => document.documentElement === root, documentElement), true);
        assert.equal(await page.evaluate(() => scrollY), y);
        assert.equal(await guide.locator('video').evaluate((video, original) => video === original, player), true);
        await expect(captions.getByText(caption, { exact: true })).toBeVisible();
        await expect(composer).toHaveValue(draft);
        await expect(resources).toHaveAttribute('aria-expanded', 'true');
        await expect(nopeca).toBeVisible();
        await expect(webDesign).toBeVisible();
        await expect(close).toBeVisible();
        return tab;
      };

      const heroNopecaTab = await openNopeca('hero');
      await heroNopecaTab.close();
      await expect(nopeca).toHaveAccessibleDescription('Opens in a new tab');
      await resources.focus();
      await page.keyboard.press('Tab');
      await expect(nopeca).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(webDesign).toBeFocused();
      const webDesignTab = await openResourceTab(page, '/services/web-design/', () => page.keyboard.press('Enter'));
      await webDesignTab.close();

      await scrollToServices(page);
      const cornerNopecaTab = await openNopeca('corner');
      await cornerNopecaTab.close();
      await page.locator('#homepage-avatar-contact-slot').evaluate((slot) => {
        window.scrollBy({ top: slot.getBoundingClientRect().top - 205, behavior: 'instant' });
      });
      const contactNopecaTab = await openNopeca('contact');

      assert.equal(voiceStarts, 1);
      assert.equal(await page.evaluate(() => window.clipboardJourney.microphoneRequests()), 1);
      await guide.getByRole('button', { name: 'Send', exact: true }).click();
      await captions.getByText(draft, { exact: true }).waitFor();
      assert.deepEqual(await page.evaluate(() => window.clipboardJourney.sentQuestions), [{ sessionId, text: draft }]);
      const reply = 'Yes, we offer photography and video for conferences.';
      const facts = await page.evaluate(async (content) => {
        const journey = window.clipboardJourney;
        const correlationId = 'external::aaaaaaaa-0000-4000-8000-000000000010';
        const result = await journey.tool({
          correlationId, query: journey.sentQuestions.at(-1).text,
          candidateResourceIds: ['public:events'], timestampUserAction: journey.typedTimestamp,
        });
        journey.caption({ role: 'persona', id: 'events-reply', correlationId, content });
        return result;
      }, reply);
      assert.match(facts, /photography and video for conferences, launches, awards and company events/i);
      await expect(captions.getByText(reply, { exact: true })).toBeVisible();
      assert.equal(context.pages().length, 2);
      assert.equal(contactNopecaTab.isClosed(), false);
      assert.equal(contactNopecaTab.url(), `${origin}/case-studies/nopeca/`);
      await contactNopecaTab.close();
      const events = clipboard.getByRole('link', { name: /Corporate Events/ });
      const eventsTab = await openResourceTab(page, '/events/corporate/', () => events.click());
      await eventsTab.close();
      await close.click();
      await guide.getByText('Voice conversation ended.').waitFor();
    } finally {
      await context.close();
    }
  }
  console.log('PASS Clipboard resource links open new tabs and preserve the current document and Voice session');
}

function installClipboardSubstitute() {
  const track = { readyState: 'live', stop() { this.readyState = 'ended'; } };
  let microphoneRequests = 0;
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
    value: async () => {
      microphoneRequests += 1;
      return { getTracks: () => [track] };
    },
  });

  const fetch = window.fetch.bind(window);
  window.fetch = async (url, options) => {
    if (url !== '/api/homepage-avatar/resources/') return fetch(url, options);
    const { correlationId, toolCallId } = JSON.parse(options.body);
    if (correlationId === 'reissued-clipboard-links') {
      const response = await fetch(url, options);
      if (!response.ok) return response;
      const result = await response.json();
      // The same verified cards can arrive in a different order with refreshed navigation links.
      const cards = result.cards.reverse().map((card) => ({ ...card, href: `${card.href}&reissued=1` }));
      return Response.json({ ...result, cards });
    }
    if (correlationId !== 'held-older-turn' && !toolCallId.startsWith('held-open-refresh')) return fetch(url, options);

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
      const tool = ({ timestampUserAction, ...call }) => callbacks.findPublicResources({
        sessionId,
        toolCallId: `tool-${call.correlationId}`,
        candidateResourceIds: ['case:nopeca'],
        ...call,
      }, timestampUserAction);
      window.clipboardJourney = {
        sessionId,
        sentQuestions: [],
        microphoneRequests: () => microphoneRequests,
        caption: callbacks.onCaption,
        turn: callbacks.onUserTurn,
        tool,
        ask(call) {
          callbacks.onUserTurn(call.correlationId);
          return tool(call);
        },
      };
    },
    getSessionId: () => sessionId,
    sendUserMessage(text) {
      window.clipboardJourney.sentQuestions.push({ sessionId, text });
      window.clipboardJourney.typedTimestamp = new Date(Date.now()).toISOString().slice(0, -1);
    },
    async stop() {},
  });
}

async function checkTypedQuestionResources(browser) {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  try {
    await page.route('**/*', (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.addInitScript(installClipboardSubstitute);
    await page.goto(origin);
    await page.getByRole('button', { name: 'Decline', exact: true }).click();
    const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
    await guide.getByRole('button', { name: 'Talk To Your Guide', exact: true }).click();
    await guide.getByText('Ready. Ask a question in English.').waitFor();
    const clipboard = guide.getByRole('region', { name: 'Resources' });
    const query = 'Do you have an example of a website for an education organisation? Please find a relevant case study.';
    const broadQuery = 'What web design services does WeTrends offer?';
    const say = (correlationId) => page.evaluate((call) => window.clipboardJourney.ask(call), { correlationId, query });
    assert.match(await say('spoken-education'), /Nopeca/);
    await clipboard.getByRole('link', { name: /Nopeca/ }).waitFor();
    await page.evaluate((query) => {
      window.clipboardJourney.refresh = window.clipboardJourney.tool({
        correlationId: 'spoken-education', toolCallId: 'held-open-refresh', query,
      });
    }, query);
    await page.waitForFunction(() => window.clipboardJourney.heldResult?.toolCallId === 'held-open-refresh');

    const input = guide.getByRole('textbox', { name: 'Type a question' });
    const noMatch = /No approved information.*Say what is missing.*enquiry route/;
    const staleSearch = /Discard this search.*current question/;
    const educationId = 'external::aaaaaaaa-0000-4000-8000-000000000001';
    const admissionsId = 'external::aaaaaaaa-0000-4000-8000-000000000002';
    const conflictingId = 'external::aaaaaaaa-0000-4000-8000-000000000003';
    const submit = async (question) => {
      await input.fill(question);
      await input.press('Enter');
      return page.evaluate(() => window.clipboardJourney.typedTimestamp);
    };
    const tool = (call) => page.evaluate((request) => window.clipboardJourney.tool(request), call);
    const educationTime = await submit(query);
    await clipboard.waitFor({ state: 'hidden', timeout: 3_000 });
    assert.match(await page.evaluate(() => {
      window.clipboardJourney.release();
      return window.clipboardJourney.refresh;
    }), staleSearch);

    const lateSpeech = await page.evaluate((query) => {
      window.clipboardJourney.turn('late-user-transcript', 'user-message');
      return window.clipboardJourney.tool({ correlationId: 'late-user-transcript', query });
    }, query);
    assert.match(lateSpeech, staleSearch);
    assert.equal(await clipboard.count(), 0);

    const education = {
      correlationId: educationId,
      query: broadQuery,
      candidateResourceIds: ['service:web-design'],
      timestampUserAction: educationTime,
    };
    assert.match(await tool({ ...education, timestampUserAction: undefined }), noMatch);
    assert.match(await tool({ ...education, timestampUserAction: `${educationTime}+00:00` }), noMatch);
    assert.match(await tool({ ...education, sessionId: 'aaaaaaaa-0000-4000-8000-000000000001' }), staleSearch);
    assert.match(await tool(education), /Nopeca.*help parents understand the offer/s);
    const nopeca = clipboard.getByRole('link', { name: /Nopeca/ });
    const href = await nopeca.getAttribute('href');
    assert.equal(new URL(href, origin).searchParams.get('sourceId'), 'case:nopeca');
    const destination = await page.request.get(new URL(href, origin).href, { maxRedirects: 0 });
    assert.equal(destination.headers().location, '/case-studies/nopeca/');
    assert.match(await tool({ ...education, correlationId: conflictingId }), staleSearch);
    assert.equal(await nopeca.isVisible(), true);

    await page.evaluate((call) => {
      window.clipboardJourney.refresh = window.clipboardJourney.tool({ ...call, toolCallId: 'held-open-refresh-typed' });
    }, education);
    await page.waitForFunction(() => window.clipboardJourney.heldResult?.toolCallId === 'held-open-refresh-typed');
    const admissionsQuery = 'What about university admissions specifically?';
    const admissionsTime = await submit(admissionsQuery);
    await clipboard.waitFor({ state: 'hidden' });
    assert.match(await tool({
      correlationId: admissionsId,
      query: `${query} ${broadQuery}`,
      candidateResourceIds: ['case:nopeca', 'service:web-design'],
      timestampUserAction: admissionsTime,
    }), noMatch);
    assert.match(await tool({ ...education, toolCallId: 'late-typed-education' }), staleSearch);
    assert.equal(await clipboard.count(), 0);

    const admissionsServiceTime = await submit('Do you provide SEO services for university admissions?');
    assert.match(await tool({
      correlationId: 'external::aaaaaaaa-0000-4000-8000-000000000005',
      query: 'SEO and content strategy services',
      candidateResourceIds: ['case:nopeca', 'service:content-strategy'],
      timestampUserAction: admissionsServiceTime,
    }), /SEO/);
    const seo = clipboard.getByRole('link', { name: /Content Strategy/i });
    await seo.waitFor({ timeout: 3_000 });
    assert.equal(new URL(await seo.getAttribute('href'), origin).searchParams.get('sourceId'), 'service:content-strategy');
    assert.equal(await nopeca.count(), 0);

    assert.match(await say('new-spoken-education'), /Nopeca/);
    await nopeca.waitFor();
    assert.match(await page.evaluate(() => {
      window.clipboardJourney.release();
      return window.clipboardJourney.refresh;
    }), staleSearch);
    assert.equal(await nopeca.isVisible(), true, 'A delayed typed result preserves the current spoken result');

    // Send two questions in one clock tick. A result could belong to either question.
    await page.evaluate(() => {
      const now = Date.now();
      Date.now = () => now;
    });
    const firstTime = await submit(query);
    const secondTime = await submit(admissionsQuery);
    assert.equal(firstTime, secondTime);
    const sameTimeDifferentId = 'external::aaaaaaaa-0000-4000-8000-000000000004';
    assert.match(await tool({ correlationId: sameTimeDifferentId, query, timestampUserAction: firstTime }), staleSearch);
    assert.equal(await clipboard.count(), 0);
    await guide.getByRole('button', { name: 'Close voice guide' }).click();
  } finally {
    await page.close();
  }
  console.log('PASS typed Clipboard resolves case:nopeca, clears on unsupported follow-up, and rejects late speech, typed and ambiguous results');
}

async function checkMobileKeyboard(browser) {
  const page = await browser.newPage({
    viewport: { width: 320, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  });
  try {
    await page.route('**/*', (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.addInitScript(installClipboardSubstitute);
    await page.addInitScript(installVisualKeyboard);
    const starts = [];
    page.on('request', (request) => {
      if (request.url() === `${origin}/api/homepage-avatar/session/` && request.method() === 'POST') starts.push(request);
    });
    await page.goto(origin);
    const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
    const clipboard = guide.getByRole('region', { name: 'Resources' });
    const notice = page.getByText('New resources available', { exact: true });
    const name = page.getByPlaceholder('John Smith');
    const next = page.getByRole('button', { name: 'Continue', exact: true });
    const step = page.getByText('Step 1 of 4', { exact: true });
    const analytics = page.getByRole('complementary', { name: 'Analytics preference' });
    await analytics.waitFor();
    await guide.getByRole('button', { name: 'Talk To Your Guide' }).click();
    await guide.getByText('Ready. Ask a question in English.').waitFor();
    const player = await guide.locator('video').elementHandle();
    await name.evaluate((input) => input.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.waitForFunction(() => document.querySelector('[aria-label="WeTrends AI guide"]').dataset.avatarPlacement === 'contact');
    await name.fill('Taylor');
    const show = guide.getByRole('button', { name: 'Show resources', exact: true });
    const keyboard = (open) => page.evaluate((inset) => window.setTestKeyboard(inset, inset), open ? 300 : 0);
    await keyboard(true);
    const beforeResources = await name.boundingBox();
    const ask = (correlationId, query, candidateResourceIds = ['case:nopeca']) => page.evaluate((call) =>
      window.clipboardJourney.ask(call), { correlationId, query, candidateResourceIds });
    const education = 'Could you show me an education website case study for an education team?';
    const admissions = 'What about an example of a university admissions website?';
    const brand = 'Can you explain your brand identity and logo design services?';
    const askForBrand = (turn) => ask(turn, brand, ['service:brand-identity']);
    assert.match(await ask('first-while-typing', education), /Nopeca/);
    await notice.waitFor({ timeout: 3_000 });
    assert.equal(await notice.getAttribute('role'), 'status');
    assert.equal(await clipboard.count(), 0, 'A verified result waits while the mobile keyboard is open');
    assert.equal(await show.count(), 0, 'A pending result cannot be opened while the mobile keyboard is open');
    const withNotice = await name.boundingBox();
    assert.ok(Math.abs(withNotice.y - beforeResources.y) < 2,
      `The notice does not move an active input on a narrow phone: ${JSON.stringify({ beforeResources, withNotice })}`);
    assert.equal(await name.evaluate((input) => document.activeElement === input), true);
    assert.equal(await step.isVisible(), true);
    for (const target of [name, notice, next]) {
      const bounds = await target.evaluate((element) => {
        const { x, y, width, height, bottom } = element.getBoundingClientRect();
        const hit = document.elementFromPoint(x + width / 2, y + height / 2);
        const { offsetTop, height: viewportHeight } = window.visualViewport;
        return { x, y, bottom, viewportTop: offsetTop, viewportBottom: offsetTop + viewportHeight, reachable: element.contains(hit) };
      });
      assert.ok(bounds.y >= bounds.viewportTop && bounds.bottom <= bounds.viewportBottom && bounds.reachable,
        `${target} is visible above the keyboard: ${JSON.stringify(bounds)}`);
    }
    await name.press('End');
    await name.pressSequentially(' Morgan');
    await keyboard(false);
    await clipboard.getByRole('link', { name: /Nopeca/ }).waitFor();
    await notice.waitFor({ state: 'hidden' });
    assert.equal(await name.inputValue(), 'Taylor Morgan');
    assert.equal(await name.evaluate((input) => document.activeElement === input), true);
    assert.equal(await step.isVisible(), true);

    await keyboard(true);
    assert.match(await page.evaluate((query) => window.clipboardJourney.tool({
      correlationId: 'first-while-typing', toolCallId: 'same-open-card-while-typing', query,
    }), education), /Nopeca/);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await clipboard.getByRole('link', { name: /Nopeca/ }).isVisible(), true,
      'A same-turn refresh of the open card does not defer it again when the keyboard reopens');
    assert.equal(await notice.count(), 0);
    await keyboard(false);

    await guide.getByRole('button', { name: 'Hide resources' }).click();
    await name.focus();
    await keyboard(true);
    assert.match(await askForBrand('new-card-while-typing'), /Brand Identity/i);
    await notice.waitFor();
    assert.match(await ask('repeated-card-replaces-pending-card', education), /Nopeca/);
    await notice.waitFor({ state: 'hidden' });
    await keyboard(false);
    assert.equal(await show.getAttribute('aria-expanded'), 'false');
    assert.equal(await clipboard.count(), 0, 'The repeated card keeps the earlier manual dismissal');

    await keyboard(true);
    assert.match(await askForBrand('resource-before-no-match'), /Brand Identity/i);
    await notice.waitFor();
    assert.match(await ask('no-match-before-keyboard-closes', admissions), /No approved information/);
    await notice.waitFor({ state: 'hidden' });
    await keyboard(false);
    assert.equal(await clipboard.count(), 0, 'An older result cannot open after an empty result');

    await keyboard(true);
    assert.match(await askForBrand('different-card-on-continue'), /Brand Identity/i);
    await notice.waitFor();
    await next.tap();
    const email = page.getByPlaceholder('john@example.com');
    await page.getByText('Step 2 of 4', { exact: true }).waitFor();
    await email.fill('taylor@example.test');
    assert.equal(await clipboard.count(), 0, 'Proceeding to another input does not imply the keyboard closed');
    await keyboard(false);
    await clipboard.getByRole('link', { name: /Brand Identity/ }).waitFor();
    await notice.waitFor({ state: 'hidden' });
    assert.equal(await clipboard.getByRole('link').count(), 1, 'Only the latest verified card opens');
    assert.equal(await email.inputValue(), 'taylor@example.test');
    assert.equal(await email.evaluate((input) => document.activeElement === input), true);
    await page.locator('form').getByRole('button').filter({ hasText: 'Back' }).tap();
    assert.equal(await name.inputValue(), 'Taylor Morgan');
    assert.equal(await guide.locator('video').evaluate((video, initial) => video === initial, player), true);
    assert.equal(starts.length, 1);
    await analytics.getByRole('button', { name: 'Decline', exact: true }).click();
    await guide.getByRole('button', { name: 'Close voice guide' }).click();
    await guide.getByText('Voice conversation ended.').waitFor();
    console.log('PASS mobile keyboard defers Clipboard, respects manual dismissal and newer turns, and preserves form progress and the voice session with the analytics notice present');
  } finally {
    await page.close();
  }
}

function installVisualKeyboard() {
  // Headless Chromium doesn't show the OS keyboard. Emit its visual viewport signal.
  const viewport = window.visualViewport;
  const readHeight = Object.getOwnPropertyDescriptor(VisualViewport.prototype, 'height').get;
  let inset = 0;
  let top = 0;
  Object.defineProperty(viewport, 'height', { get: () => readHeight.call(viewport) - inset });
  Object.defineProperty(viewport, 'offsetTop', { get: () => top });
  window.setTestKeyboard = (nextInset, offsetTop = 0) => {
    inset = nextInset;
    top = offsetTop;
    viewport.dispatchEvent(new Event('resize'));
    viewport.dispatchEvent(new Event('scroll'));
  };
}

async function checkMobileComposerKeyboard(browser) {
  for (const placement of ['hero', 'corner', 'contact']) {
    await checkComposerAtPlacement(browser, placement);
  }
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 600, height: 450 }]) {
    await checkDockedKeyboardControls(browser, viewport);
  }
  console.log('PASS the mobile composer keyboard preserves controls, draft and focus in Hero, corner and contact, and opens only current cards when there is room');
}

async function checkDockedKeyboardControls(browser, viewport) {
  const page = await browser.newPage({ viewport, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  try {
    await page.route('**/*', (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.addInitScript(installClipboardSubstitute);
    await page.addInitScript(installVisualKeyboard);
    await page.goto(origin);
    // The development diagnostics portal can cover the fixed Privacy choices button.
    await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
    const decline = page.getByRole('button', { name: 'Decline', exact: true });
    await decline.tap();
    const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
    await guide.getByRole('button', { name: 'Talk To Your Guide' }).tap();
    const composer = guide.getByRole('textbox', { name: 'Type a question' });
    const send = guide.getByRole('button', { name: 'Send', exact: true });
    const close = guide.getByRole('button', { name: 'Close voice guide' });
    await close.waitFor();
    await page.locator('#homepage-avatar-contact-slot').evaluate(async (slot) => {
      window.scrollBy({ top: slot.getBoundingClientRect().top - 205, behavior: 'instant' });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    assert.equal(await guide.getAttribute('data-avatar-placement'), 'contact');
    await page.evaluate(() => document.fonts.ready);
    const prompt = await composer.evaluate((input) => {
      const style = getComputedStyle(input);
      const context = document.createElement('canvas').getContext('2d');
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      return {
        text: context.measureText(input.placeholder).width,
        space: input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
      };
    });
    assert.ok(prompt.space >= prompt.text, `The full input prompt fits at ${viewport.width}px: ${JSON.stringify(prompt)}`);

    const privacy = page.getByRole('button', { name: 'Privacy choices' });
    if (viewport.width === 600) {
      await page.evaluate(async () => {
        scrollBy({ top: -55, behavior: 'instant' });
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      const privacyChoice = await privacy.boundingBox();
      for (const control of [composer, send, close]) {
        const bounds = await control.boundingBox();
        assert.ok(bounds.x + bounds.width <= privacyChoice.x || bounds.x >= privacyChoice.x + privacyChoice.width ||
          bounds.y + bounds.height <= privacyChoice.y || bounds.y >= privacyChoice.y + privacyChoice.height,
        `${control} stays clear of Privacy choices on a short screen: ${JSON.stringify({ bounds, privacyChoice })}`);
      }
    }

    const inset = Math.round(viewport.height * 0.53);
    const keyboard = (height) => page.evaluate((keyboardHeight) => window.setTestKeyboard(keyboardHeight), height);
    await composer.tap();
    await composer.fill('Local docked question');
    await keyboard(inset);
    for (const control of [composer, send, close]) {
      const bounds = await control.evaluate((element) => {
        const { x, y, width, height, bottom } = element.getBoundingClientRect();
        const hit = document.elementFromPoint(x + width / 2, y + height / 2);
        return { y, bottom, limit: window.visualViewport.height, hit: element.contains(hit) };
      });
      assert.ok(bounds.y >= 0 && bounds.bottom <= bounds.limit && bounds.hit,
        `${control} stays reachable with the keyboard open at ${viewport.width}px: ${JSON.stringify(bounds)}`);
    }
    await send.tap();
    await guide.getByRole('region', { name: 'Live captions' }).getByText('Local docked question').waitFor();
    await keyboard(0);

    const form = page.locator('#contact form');
    const name = form.getByPlaceholder('John Smith');
    await name.tap();
    await keyboard(inset);
    // The browser pans to a focused field when the real keyboard opens.
    await name.evaluate(async (field) => {
      scrollBy({ top: field.getBoundingClientRect().top - window.visualViewport.height / 2, behavior: 'instant' });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    assert.equal(await name.evaluate((field) => document.activeElement === field), true);
    await page.keyboard.type('Local Browser Check');
    await keyboard(0);
    await form.getByRole('button', { name: 'Continue' }).tap();
    await page.getByText('Step 2 of 4', { exact: true }).waitFor();
    const email = form.getByPlaceholder('john@example.com');
    await email.fill('local@example.test');
    const documentElement = await page.locator('html').elementHandle();
    const player = await guide.locator('video').elementHandle();
    await privacy.tap();
    const preferences = page.getByRole('dialog', { name: 'Privacy choices' });
    await preferences.getByRole('button', { name: 'Decline', exact: true }).tap();
    await preferences.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('html').evaluate((root, original) => root === original, documentElement), true);
    assert.equal(await guide.locator('video').evaluate((video, original) => video === original, player), true);
    assert.equal(await email.inputValue(), 'local@example.test');
    await guide.getByRole('region', { name: 'Live captions' }).getByText('Local docked question').waitFor();
    await close.tap();
    await guide.getByText('Voice conversation ended.').waitFor();
    console.log(`PASS docked voice, enquiry and Privacy choices at ${viewport.width}×${viewport.height} after a simulated keyboard cycle`);
  } finally {
    await page.close();
  }
}

async function checkComposerAtPlacement(browser, placement) {
  const page = await browser.newPage({
    viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  });
  try {
    await page.route('**/*', (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.addInitScript(installClipboardSubstitute);
    await page.addInitScript(installVisualKeyboard);
    await page.goto(origin);
    await page.getByRole('button', { name: 'Decline', exact: true }).click();
    const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
    const composer = guide.getByRole('textbox', { name: 'Type a question' });
    const clipboard = guide.getByRole('region', { name: 'Resources' });
    const notice = guide.getByText('New resources available', { exact: true });
    const show = guide.getByRole('button', { name: 'Show resources' });
    const close = guide.getByRole('button', { name: 'Close voice guide' });
    const send = guide.getByRole('button', { name: 'Send', exact: true });
    await guide.getByRole('button', { name: 'Talk To Your Guide' }).click();
    if (placement === 'hero') await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    if (placement === 'corner') await scrollToServices(page);
    if (placement === 'contact') {
      await page.locator('#homepage-avatar-contact-slot').evaluate((slot) => {
        window.scrollBy({ top: slot.getBoundingClientRect().top - 205, behavior: 'instant' });
      });
    }
    await guide.locator('video').waitFor();
    await page.waitForFunction((position) =>
      document.querySelector('[aria-label="WeTrends AI guide"]').dataset.avatarPlacement === position, placement);
    const player = await guide.locator('video').elementHandle();
    await composer.evaluate((input) => input.focus({ preventScroll: true }));
    await page.keyboard.insertText('My unfinished question');
    assert.equal(await guide.getAttribute('data-avatar-placement'), placement);
    // Mobile browsers can resize the visual viewport before they pan to the focused input.
    const openKeyboard = () => page.evaluate(() => window.setTestKeyboard(300));
    const closeKeyboard = () => page.evaluate(() => window.setTestKeyboard(0));
    const ask = (correlationId, query, candidateResourceIds) => page.evaluate((call) =>
      window.clipboardJourney.ask(call), { correlationId, query, candidateResourceIds });
    const askForEducation = (turn) => ask(turn,
      'Could you show me an education website case study for an education team?', ['case:nopeca']);
    const askForBrand = (turn) => ask(turn,
      'Can you explain your brand identity and logo design services?', ['service:brand-identity']);

    await openKeyboard();
    assert.match(await askForEducation('first-card-with-composer-keyboard'), /Nopeca/);
    await notice.waitFor({ timeout: 3_000 });
    assert.equal(await clipboard.count(), 0, `Clipboard waits for available space in ${placement}`);
    assert.equal(await show.count(), 0);
    const assertReachable = async () => {
      for (const control of [composer, send, close, notice]) {
        const bounds = await control.evaluate((element) => {
          const { x, y, width, height, bottom } = element.getBoundingClientRect();
          const { offsetTop, height: viewportHeight } = window.visualViewport;
          const hit = document.elementFromPoint(x + width / 2, y + height / 2);
          return { y, bottom, top: offsetTop, limit: offsetTop + viewportHeight, hit: element.contains(hit) };
        });
        assert.ok(bounds.y >= bounds.top && bounds.bottom <= bounds.limit && bounds.hit,
          `${control} stays reachable while editing in ${placement}: ${JSON.stringify(bounds)}`);
      }
    };
    await assertReachable();
    if (placement !== 'corner') {
      await page.evaluate(() => window.setTestKeyboard(300, 60));
      await assertReachable();
    }
    assert.equal(await guide.getAttribute('data-avatar-placement'), placement);
    await closeKeyboard();
    await clipboard.getByRole('link', { name: /Nopeca/ }).waitFor();
    await notice.waitFor({ state: 'hidden' });
    assert.equal(await composer.inputValue(), 'My unfinished question');
    assert.equal(await composer.evaluate((field) => document.activeElement === field), true);
    assert.equal(await guide.locator('video').evaluate((video, original) => video === original, player), true);

    if (placement === 'corner') {
      await openKeyboard();
      assert.match(await askForBrand('pending-card-at-corner'), /Brand Identity/i);
      await notice.waitFor();
      assert.match(await ask('unsupported-follow-up',
        'What about an example of a university admissions website?', ['case:nopeca']),
        /No approved information/);
      await notice.waitFor({ state: 'hidden' });
      await closeKeyboard();
      assert.equal(await clipboard.count(), 0, 'An older card cannot open after a newer empty turn');

      // A shorter keyboard leaves room above the compact guide for the Clipboard.
      await page.evaluate(() => window.setTestKeyboard(140));
      assert.match(await askForBrand('room-for-clipboard'), /Brand Identity/i);
      const card = clipboard.getByRole('link', { name: /Brand Identity/ });
      await card.waitFor({ timeout: 3_000 });
      const cardVisibility = await card.evaluate(async (link) => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const bounds = link.getBoundingClientRect();
        const { offsetTop, height } = window.visualViewport;
        const x = bounds.left + bounds.width / 2;
        const y = Math.min(offsetTop + height - 1, bounds.top + 22);
        const hit = document.elementFromPoint(x, y);
        return {
          visible: y >= offsetTop && link.contains(hit), x, y, hit: hit?.className,
          link: bounds.toJSON(), panel: link.closest('section').getBoundingClientRect().toJSON(),
        };
      });
      assert.equal(cardVisibility.visible, true, `The card stays reachable when the viewport has room: ${JSON.stringify(cardVisibility)}`);
      assert.equal(await notice.count(), 0);
      assert.equal(await composer.evaluate((field) => document.activeElement === field), true);
      await closeKeyboard();
    }
  } finally {
    await page.close();
  }
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.HOMEPAGE_AVATAR_TEST_CHROME || undefined,
  });

  try {
    if (process.argv.includes('--typed')) {
      await checkTypedQuestionResources(browser);
      return;
    }
    if (process.argv.includes('--hero')) {
      await checkHeroClipboardExpansion(browser);
      return;
    }
    if (process.argv.includes('--motion')) {
      await checkHeroClipboardMotion(browser);
      return;
    }
    if (process.argv.includes('--dock')) {
      await checkDockWithOpenClipboard(browser);
      return;
    }
    if (process.argv.includes('--composer-keyboard')) {
      await checkMobileComposerKeyboard(browser);
      return;
    }
    await checkResourceLinks(browser);
    if (process.argv.includes('--resource-links')) return;
    await checkHeroClipboardExpansion(browser);
    await checkHeroClipboardMotion(browser);
    await checkDockWithOpenClipboard(browser);
    await checkTypedQuestionResources(browser);
    await checkMobileKeyboard(browser);
    await checkMobileComposerKeyboard(browser);
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    let providerRequests = 0;
    let resourceRequests = 0;
    let voiceStarts = 0;
    page.on('request', (request) => {
      if (request.url() === `${origin}/api/homepage-avatar/resources/`) resourceRequests += 1;
      if (request.url() === `${origin}/api/homepage-avatar/session/` && request.method() === 'POST') voiceStarts += 1;
    });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === 'anam.ai' || url.hostname.endsWith('.anam.ai')) providerRequests += 1;
      return url.origin === origin ? route.continue() : route.abort();
    });

    await page.addInitScript(installClipboardSubstitute);

    await page.goto(origin);
    const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
    const clipboard = guide.getByRole('region', { name: 'Resources' });
    const status = guide.getByRole('status');
    const noMatch = /No approved information.*Say what is missing.*enquiry route/;
    const staleSearch = /Discard this search.*current question/;
    await page.getByRole('button', { name: 'Decline', exact: true }).click();
    await guide.getByRole('button', { name: 'Talk To Your Guide' }).click();
    await status.getByText('Ready. Ask a question in English.').waitFor();

    const openCard = async (name, pathname) => {
      const href = await clipboard.getByRole('link', { name }).getAttribute('href');
      const response = await page.request.get(new URL(href, origin).href, { maxRedirects: 0 });
      assert.equal(response.headers().location, pathname);
    };
    const ask = (call) => page.evaluate((request) => window.clipboardJourney.ask(request), call);
    const educationQuery = 'Could you show me an education website case study for an education team?';
    const admissionsQuery = 'What about university admissions specifically?';
    const education = await ask({
      correlationId: 'education-website',
      query: educationQuery,
    });
    assert.match(education, /Nopeca.*help parents understand the offer/s);
    await openCard(/Nopeca/, '/case-studies/nopeca/');
    assert.equal(await clipboard.getByRole('link').count(), 1);

    const nopecaCard = clipboard.getByRole('link', { name: /Nopeca/ });
    await nopecaCard.focus();
    await page.evaluate((query) => {
      window.clipboardJourney.refresh = window.clipboardJourney.tool({
        correlationId: 'education-website', toolCallId: 'held-open-refresh', query,
      });
    }, educationQuery);
    await page.waitForFunction(() => window.clipboardJourney.heldResult?.toolCallId === 'held-open-refresh');
    assert.equal(await nopecaCard.isVisible(), true, 'Open Clipboard stays visible while the same turn refreshes');
    const refresh = await page.evaluate(() => {
      window.clipboardJourney.release();
      return window.clipboardJourney.refresh;
    });
    assert.match(refresh, /Nopeca/);
    assert.equal(await nopecaCard.evaluate((link) => document.activeElement === link), true);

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

    assert.match(await page.evaluate((query) => window.clipboardJourney.tool({
      correlationId: 'education-and-web-design',
      toolCallId: 'same-turn-authoritative-no-match',
      query,
    }), admissionsQuery), noMatch);
    await clipboard.waitFor({ state: 'hidden', timeout: 3_000 });

    await page.evaluate((query) => {
      window.clipboardJourney.olderReply = window.clipboardJourney.ask({ correlationId: 'held-older-turn', query });
    }, educationQuery);
    await page.waitForFunction(() => window.clipboardJourney.heldResult?.correlationId === 'held-older-turn');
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
    const contact = page.getByRole('link', { name: 'Start Your Project' }).first();
    assert.equal(await contact.getAttribute('href'), '/#contact');
    await contact.click();
    await page.waitForURL(`${origin}/#contact`);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(origin);
    await guide.getByRole('button', { name: 'Talk To Your Guide' }).click();
    await status.getByText('Ready. Ask a question in English.').waitFor();
    const startsBeforeControls = voiceStarts;
    const hideClipboard = guide.getByRole('button', { name: 'Hide resources', exact: true });
    const showClipboard = guide.getByRole('button', { name: 'Show resources', exact: true });
    assert.equal(await showClipboard.count(), 0, 'An empty Clipboard has no open action');

    const pairedCards = {
      query: 'Do you design websites for education clients, and what web design services do you offer?',
      candidateResourceIds: ['case:nopeca', 'service:web-design'],
    };
    assert.match(await ask({ correlationId: 'first-clipboard-cards', ...pairedCards }), /help parents understand the offer/);
    await clipboard.getByRole('link', { name: /Nopeca/ }).waitFor();
    assert.equal(await hideClipboard.getAttribute('aria-expanded', { timeout: 3000 }), 'true');
    await hideClipboard.click();
    await clipboard.waitFor({ state: 'hidden' });
    assert.equal(await showClipboard.getAttribute('aria-expanded'), 'false');
    assert.equal(await showClipboard.evaluate((button) => document.activeElement === button), true);

    await scrollToServices(page);
    assert.equal(await clipboard.count(), 0, 'Scrolling preserves the collapsed Clipboard');
    await page.keyboard.press('Enter');
    await openCard(/Nopeca/, '/case-studies/nopeca/');
    await openCard(/Web Design/, '/services/web-design/');
    assert.equal(await hideClipboard.evaluate((button) => document.activeElement === button), true);
    await page.keyboard.press('Space');
    await clipboard.waitFor({ state: 'hidden' });

    const brandIdentity = {
      query: 'Can you explain your brand identity and logo design services?',
      candidateResourceIds: ['service:brand-identity'],
    };
    assert.match(await page.evaluate((request) => window.clipboardJourney.tool(request), {
      correlationId: 'first-clipboard-cards',
      toolCallId: 'same-turn-different-clipboard-cards',
      ...brandIdentity,
    }), /Brand Identity/i);
    await showClipboard.waitFor();
    assert.equal(await clipboard.count(), 0, 'Even different approved resources do not reverse a collapse in the same turn');

    assert.match(await ask({ correlationId: 'reissued-clipboard-links', ...pairedCards }), /help parents understand the offer/);
    await showClipboard.waitFor();
    assert.equal(await clipboard.count(), 0, 'The same resources stay hidden when reordered or given different links in a later turn');
    await showClipboard.click();
    const refreshedLinks = clipboard.getByRole('link');
    assert.equal(await refreshedLinks.count(), 2);
    assert.match(await refreshedLinks.first().textContent(), /Web Design/);
    assert.match(await refreshedLinks.first().getAttribute('href'), /&reissued=1$/);
    await hideClipboard.click();

    assert.match(await ask({ correlationId: 'subset-of-clipboard-cards', query: educationQuery }), /help parents understand the offer/);
    await showClipboard.waitFor();
    assert.equal(await clipboard.count(), 0, 'A subset of previously shown cards contains no new resources');
    await showClipboard.click();
    await openCard(/Nopeca/, '/case-studies/nopeca/');
    assert.equal(await clipboard.getByRole('link').count(), 1, 'Manual reopening shows only the current turn’s cards');
    await hideClipboard.click();

    assert.match(await ask({ correlationId: 'later-new-clipboard-card', ...brandIdentity }), /Brand Identity/i);
    await openCard(/Brand Identity/, '/services/brand-identity/');
    await hideClipboard.click();
    assert.match(await page.evaluate((request) => window.clipboardJourney.tool(request), {
      correlationId: 'later-new-clipboard-card',
      toolCallId: 'another-result-in-later-clipboard-turn',
      ...pairedCards,
    }), /help parents understand the offer/);
    await showClipboard.waitFor();
    assert.equal(await clipboard.count(), 0, 'A later turn can automatically reopen Clipboard at most once');

    await showClipboard.evaluate((button) => button.focus({ preventScroll: true }));
    assert.match(await ask({ correlationId: 'empty-after-clipboard-collapse', query: admissionsQuery }), noMatch);
    await showClipboard.waitFor({ state: 'hidden' });
    assert.equal(await close.evaluate((button) => document.activeElement === button), true,
      'Focus moves to Close when a new turn removes the focused Clipboard toggle');
    assert.equal(await clipboard.count(), 0);
    await status.getByText('Ready. Ask a question in English.').waitFor();
    assert.equal(voiceStarts, startsBeforeControls, 'Clipboard controls and scrolling keep the same voice attempt');
    await page.keyboard.press('Enter');
    await status.getByText('Voice conversation ended.').waitFor();

    assert.equal(providerRequests, 0);
    console.log('PASS homepage Clipboard preserves visible cards during same-turn refresh and clears them on authoritative no-match');
    console.log('PASS homepage Clipboard opens left on desktop and above on mobile, preserves focused controls, and excludes stale or unapproved results');
    console.log('PASS homepage Clipboard stays collapsed for repeated or same-turn cards, reopens for new verified resources, and preserves the voice attempt');
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
