const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = process.env.HOMEPAGE_AVATAR_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);
const sessionPath = '/api/homepage-avatar/session/';
const maxDockGap = 28;

async function settleScroll(page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function expectCorner(guide, action) {
  await action.waitFor({ state: 'visible', timeout: 5_000 });
  const geometry = await guide.evaluate((element, label) => {
    const { top, right, bottom, width } = element.getBoundingClientRect();
    const button = [...element.querySelectorAll('button')].find((candidate) => candidate.textContent.trim() === label);
    const control = button.getBoundingClientRect();
    return {
      top, right, bottom, width,
      viewport: { width: document.documentElement.clientWidth, height: innerHeight },
      canClick: button.contains(document.elementFromPoint(
        control.left + control.width / 2,
        control.top + control.height / 2,
      )),
    };
  }, await action.textContent());
  assert.ok(geometry.top > 0, `Guide should be in the viewport: ${JSON.stringify(geometry)}`);
  assert.ok(geometry.right <= geometry.viewport.width && geometry.bottom <= geometry.viewport.height);
  assert.ok(geometry.viewport.width - geometry.right < 26, 'Guide should be near the right edge');
  assert.ok(geometry.viewport.height - geometry.bottom < 32, 'Guide should be near the bottom edge');
  assert.ok(geometry.width <= 348, 'Corner guide should have a compact width');
  assert.equal(geometry.canClick, true, 'A visitor can hit the corner control');
}

async function scrollToServices(page) {
  await page.locator('#subhero').evaluate((element) => {
    window.scrollTo({ top: element.offsetTop + innerHeight / 2, behavior: 'instant' });
  });
  await settleScroll(page);
}

async function expectSameFocus(action) {
  assert.equal(await action.evaluate((button) => document.activeElement === button), true);
}

async function dragScrollbarToTop(page) {
  // Draw a thumb so headless Chrome has a native scrollbar to grab.
  await page.addStyleTag({ content: 'html::-webkit-scrollbar { width: 16px; } html::-webkit-scrollbar-thumb { background: #aaa; }' });
  await settleScroll(page);
  const { x, thumbTop, thumbHeight } = await page.evaluate(() => {
    const { clientWidth, scrollHeight } = document.scrollingElement;
    return {
      x: (clientWidth + innerWidth) / 2,
      thumbTop: scrollY * innerHeight / scrollHeight,
      thumbHeight: innerHeight * innerHeight / scrollHeight,
    };
  });
  await page.mouse.move(x, thumbTop + thumbHeight / 2);
  await settleScroll(page);
  await page.mouse.down();
  await settleScroll(page);
  // Let Chrome process the native drag before releasing the thumb.
  await page.mouse.move(x, 0, { steps: 20 });
  await page.waitForFunction(() => scrollY === 0, null, { timeout: 5_000 });
  await page.mouse.up();
  await settleScroll(page);
  assert.equal(await page.evaluate(() => scrollY), 0, 'Dragging the scrollbar back to the top returns to the Hero');
}

async function openHomepage(browser, options, hash = '') {
  const page = await browser.newPage(options);
  const requests = { start: [], close: [] };
  await page.route('**/*', (route) => {
    const target = new URL(route.request().url());
    return target.origin === origin ? route.continue() : route.abort();
  });
  page.on('request', (request) => {
    if (request.url() !== origin + sessionPath) return;
    if (request.method() === 'POST') requests.start.push(request);
    if (request.method() === 'DELETE') requests.close.push(request);
  });
  await page.addInitScript(() => {
    let resolvePermission;
    let resolveConnection;
    const probe = window.avatarScroll = {
      microphoneTracks: [],
      connections: [],
      permissionHeld: false,
      connectionHeld: false,
      grantPermission() { resolvePermission(); },
      finishConnecting() { resolveConnection(); },
    };

    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async ({ audio, video }) => {
        if (audio !== true || video !== false) throw new Error('Unexpected media request');
        const track = { readyState: 'live', stop() { this.readyState = 'ended'; } };
        probe.microphoneTracks.push(track);
        if (probe.permissionHeld) await new Promise((resolve) => { resolvePermission = resolve; });
        return { getTracks: () => [track] };
      },
    });

    window.__wetrendsAvatarSubstitute = (callbacks, { attemptId, sessionToken }) => {
      probe.disconnect = callbacks.onClosed;
      let sessionId = null;
      let audioContext;
      let stream;
      let timer;
      const connection = { attemptId, stops: 0, video: null };
      return {
        async start(video, microphone) {
          if (sessionToken !== `substitute-only.${attemptId}` || !(video instanceof HTMLVideoElement)
            || microphone.getTracks()[0]?.readyState !== 'live') throw new Error('Unexpected avatar startup');
          connection.video = video;
          probe.connections.push(connection);

          if (probe.connectionHeld) await new Promise((resolve) => { resolveConnection = resolve; });

          const canvas = document.createElement('canvas');
          canvas.width = 160;
          canvas.height = 100;
          const ctx = canvas.getContext('2d');
          const paint = () => {
            ctx.fillStyle = 'rgb(200 44 91)';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.fillStyle = 'white';
            ctx.fillRect(Math.floor(performance.now() / 10) % canvas.width, 0, 10, canvas.height);
          };
          paint();
          timer = setInterval(paint, 50);
          stream = canvas.captureStream(20);

          audioContext = new AudioContext();
          const output = audioContext.createMediaStreamDestination();
          const silent = audioContext.createGain();
          silent.gain.value = 0;
          const oscillator = audioContext.createOscillator();
          oscillator.connect(silent).connect(output);
          oscillator.start();
          stream.addTrack(output.stream.getAudioTracks()[0]);
          video.srcObject = stream;

          sessionId = attemptId;
          callbacks.onSessionId(sessionId);
          await callbacks.onReady(sessionId);
          connection.readyAt = Date.now();
        },
        getSessionId() { return sessionId; },
        async stop() {
          connection.stops += 1;
          clearInterval(timer);
          stream?.getTracks().forEach((track) => track.stop());
          await audioContext?.close();
        },
      };
    };
  });

  assert.equal((await page.goto(origin + hash)).status(), 200);
  const notice = page.getByRole('complementary', { name: 'Analytics preference' });
  await notice.getByRole('button', { name: 'Decline' }).waitFor({ timeout: 20_000 });
  assert.notEqual(await notice.evaluate((element) => getComputedStyle(element).position), 'fixed');

  const guide = page.getByRole('region', { name: 'WeTrends AI guide' });
  const start = guide.getByRole('button', { name: 'Talk To Your Guide' });
  await start.waitFor({ timeout: 20_000 });
  return { page, notice, guide, start, requests };
}

async function expectGuideReadingOrder(page, docked) {
  const browserSession = await page.context().newCDPSession(page);
  try {
    const { nodes } = await browserSession.send('Accessibility.getFullAXTree');
    const byId = new Map(nodes.map((node) => [node.nodeId, node]));
    const order = [];
    function visit(node) {
      if (!node.ignored) order.push(node);
      for (const id of node.childIds ?? []) visit(byId.get(id));
    }
    visit(nodes[0]);

    const index = (role, name) => order.findIndex((node) => node.role.value === role && node.name?.value === name);
    const guides = order.filter((node) => node.role.value === 'region' && node.name?.value === 'WeTrends AI guide');
    assert.equal(guides.length, 1, 'Chromium exposes one guide region');
    const guide = order.indexOf(guides[0]);
    const heading = index('heading', "Let's Work Together");
    const contactInfo = index('link', 'Got questions? View our FAQs');
    const step = order.findIndex((node) => node.role.value === 'paragraph' &&
      node.childIds?.map((id) => byId.get(id)?.name?.value).join('') === 'Step 1 of 4');
    assert.ok(heading >= 0 && contactInfo >= 0 && step >= 0, 'Chromium exposes the enquiry heading, details and step label');
    const actual = [[guide, 'guide'], [heading, 'heading'], [contactInfo, 'contact details'], [step, 'step label']]
      .sort(([a], [b]) => a - b).map(([, name]) => name);
    assert.deepEqual(actual, docked ? ['heading', 'contact details', 'guide', 'step label'] : ['guide', 'heading', 'contact details', 'step label']);
  } finally {
    await browserSession.detach();
  }
}

async function directContactAndFastReverse(browser) {
  for (const mobile of [false, true]) {
    const { page, guide, start, requests } = await openHomepage(browser, {
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: 'reduce',
    }, '/#contact');
    const step = page.getByText('Step 1 of 4');
    const originalGuide = await guide.elementHandle();
    await page.evaluate(() => document.fonts.ready);
    await settleScroll(page);
    assert.equal(await page.evaluate(() => document.activeElement === document.body), true);
    const stepY = () => step.evaluate((element) => element.getBoundingClientRect().top + scrollY);

    if (mobile) {
      // The existing hash targets the contact heading, above the stacked mobile form.
      await expectCorner(guide, start);
      await scrollIntoForm(page, step);
      await expectDocked(guide, step);
      await page.setViewportSize({ width: 430, height: 900 });
      await settleScroll(page);
      await expectDocked(guide, step);
      await expectGuideReadingOrder(page, true);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    } else {
      await expectDocked(guide, step);
      await expectGuideReadingOrder(page, true);
      await dragScrollbarToTop(page);
    }
    await settleScroll(page);
    assert.ok((await guide.boundingBox()).width > 348, 'Guide should return to its Hero width');
    await expectGuideReadingOrder(page, false);
    const documentStepTop = await stepY();
    await scrollToServices(page);
    await expectCorner(guide, start);
    await step.evaluate((element) => window.scrollBy({
      top: element.getBoundingClientRect().top - innerHeight * 0.75,
      behavior: 'instant',
    }));
    await settleScroll(page);
    await expectDocked(guide, step);
    assert.ok(Math.abs(await stepY() - documentStepTop) < 2, 'Moving the voice entry keeps the enquiry steps in place');
    assert.equal(await guide.evaluate((element, original) => element === original, originalGuide), true);
    assert.equal(requests.start.length, 0);
    await page.close();
  }
  console.log('PASS the same voice entry follows direct contact, desktop scrollbar dragging and fast scroll on desktop and mobile');
  console.log('PASS Chromium reads the docked guide after contact information and before the enquiry steps, then restores Hero order');
}

async function idleScroll(browser) {
  const { page, guide, start, requests } = await openHomepage(browser, {
    viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce',
  });
  const originalGuide = await guide.elementHandle();
  const nextSection = page.locator('#subhero');
  await page.evaluate(() => document.fonts.ready);
  await settleScroll(page);
  await start.focus();
  const nextSectionTop = await nextSection.evaluate((element) => element.offsetTop);
  await scrollToServices(page);
  await expectCorner(guide, start);
  assert.equal(await guide.getByRole('link').count(), 0);
  await expectSameFocus(start);
  assert.equal(await guide.evaluate((element, original) => element === original, originalGuide), true);
  assert.equal(await nextSection.evaluate((element) => element.offsetTop), nextSectionTop);
  assert.equal(await page.evaluate(() => window.avatarScroll.microphoneTracks.length), 0);
  assert.equal(requests.start.length, 0);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await settleScroll(page);
  assert.ok((await guide.boundingBox()).width > 348, 'Guide should return to its full Hero width');
  assert.equal(await nextSection.evaluate((element) => element.offsetTop), nextSectionTop);
  await expectSameFocus(start);
  await page.close();
  console.log('PASS homepage shows the same single, focused voice entry after scrolling away and back');
}

async function welcomeAndTravel(browser) {
  const { page, notice, guide, start } = await openHomepage(browser, {
    viewport: { width: 1440, height: 1400 }, reducedMotion: 'no-preference',
  });
  await notice.getByRole('button', { name: 'Decline' }).click();
  await settleScroll(page);
  const frame = guide.locator('img');
  const hero = await frame.boundingBox();
  assert.ok(hero.height > hero.width, 'The guide opens in a portrait frame');

  const sizes = [];
  for (const top of [240, 480, 240]) {
    await page.evaluate((position) => window.scrollTo({ top: position, behavior: 'instant' }), top);
    await settleScroll(page);
    sizes.push(await frame.boundingBox());
  }
  await scrollToServices(page);
  await expectCorner(guide, start);
  const corner = await frame.boundingBox();
  for (const dimension of ['width', 'height']) {
    assert.ok(hero[dimension] > sizes[0][dimension] && sizes[0][dimension] > sizes[1][dimension]
      && sizes[1][dimension] > corner[dimension], `The frame gets smaller in ${dimension} as it floats to the corner`);
    assert.equal(sizes[0][dimension], sizes[2][dimension], 'Reversing the scroll restores the previous size');
  }
  assert.ok(corner.width > corner.height, 'The floating guide keeps a compact landscape frame');
  await page.close();
  console.log('PASS the Avatar opens at Hero size and scales in both scroll directions');
}

async function cancelFromCorner(browser) {
  const { page, guide, start, requests } = await openHomepage(browser, {
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  });
  await page.evaluate(() => { window.avatarScroll.permissionHeld = true; });
  await scrollToServices(page);
  await expectCorner(guide, start);
  await start.focus();
  await start.evaluate((button) => {
    button.click();
    button.click();
  });
  await guide.getByRole('status').getByText('Allow microphone access to continue.').waitFor();
  const cancel = guide.getByRole('button', { name: 'Cancel voice guide' });
  await expectSameFocus(cancel);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await settleScroll(page);
  await scrollToServices(page);
  await expectCorner(guide, cancel);
  assert.equal(await page.evaluate(() => window.avatarScroll.microphoneTracks.length), 1);
  assert.equal(requests.start.length, 0);
  await expectSameFocus(cancel);
  await page.keyboard.press('Space');
  await guide.getByRole('status').getByText('Voice guide startup cancelled.').waitFor();
  await page.evaluate(() => window.avatarScroll.grantPermission());
  await page.waitForFunction(() => window.avatarScroll.microphoneTracks[0].readyState === 'ended');
  assert.equal(requests.start.length, 0);
  await page.close();
  console.log('PASS mobile corner start deduplicates permission and retains keyboard cancellation through a return to the Hero');
}

async function mediaFollowsScroll(browser) {
  const { page, guide, start, requests } = await openHomepage(browser, {
    viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference',
  });
  await page.evaluate(() => { window.avatarScroll.connectionHeld = true; });
  await scrollToServices(page);
  await expectCorner(guide, start);
  await start.focus();
  await page.keyboard.press('Enter');
  const cancel = guide.getByRole('button', { name: 'Cancel voice guide' });
  await guide.getByRole('status').getByText('Connecting the voice guide…').waitFor();
  await page.waitForFunction(() => window.avatarScroll.connections.length === 1);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await settleScroll(page);
  assert.ok((await guide.boundingBox()).width > 348, 'Connecting guide should return to the Hero');
  await scrollToServices(page);
  await expectCorner(guide, cancel);
  await expectSameFocus(cancel);
  await page.evaluate(() => window.avatarScroll.finishConnecting());
  await guide.getByRole('status').getByText('Ready. Ask a question in English.').waitFor();
  const close = guide.getByRole('button', { name: 'Close voice guide' });
  await expectCorner(guide, close);

  const player = guide.locator('video');
  await page.waitForFunction(() => window.avatarScroll.connections[0].video.currentTime > 0);
  const originalVideo = await player.elementHandle();
  const before = await player.evaluate((video) => video.currentTime);

  const step = page.getByText('Step 1 of 4');
  await scrollIntoForm(page, step);
  await expectDocked(guide, step);
  await expectSameFocus(close);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1500, height: 1000 });
  await settleScroll(page);
  // The enquiry can finish moving after the first dock placement update.
  await page.waitForFunction(({ panel, stepLabel, maxGap }) => {
    const gap = stepLabel.parentElement.getBoundingClientRect().top - panel.getBoundingClientRect().bottom;
    return gap >= 0 && gap <= maxGap;
  }, { panel: await guide.elementHandle(), stepLabel: await step.elementHandle(), maxGap: maxDockGap }, { timeout: 1_000 });
  await expectDocked(guide, step);
  await expectSameFocus(close);

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await settleScroll(page);
  assert.ok((await guide.boundingBox()).width > 348, 'Live guide should return to the Hero');
  await expectSameFocus(close);
  await page.setViewportSize({ width: 760, height: 800 });
  await scrollToServices(page);
  await expectCorner(guide, close);
  await page.waitForFunction((initialTime) => window.avatarScroll.connections[0].video.currentTime > initialTime, before);

  assert.equal(await player.evaluate((video, original) => video === original && !video.paused, originalVideo), true);
  assert.deepEqual(await player.evaluate((video) => video.srcObject.getTracks().map((track) => [track.kind, track.readyState]).sort()), [
    ['audio', 'live'], ['video', 'live'],
  ]);
  assert.equal(await page.evaluate(() => window.avatarScroll.microphoneTracks.length), 1);
  assert.equal(requests.start.length, 1);
  const session = await (await requests.start[0].response()).json();

  await expectSameFocus(close);
  await page.keyboard.press('Enter');
  await guide.getByRole('status').getByText('Voice conversation ended.').waitFor();
  await page.waitForFunction(() => window.avatarScroll.connections[0].stops === 1);
  assert.equal(await page.evaluate(() => window.avatarScroll.microphoneTracks[0].readyState), 'ended');
  assert.equal(await player.count(), 0);
  assert.deepEqual(requests.close.map((request) => request.postDataJSON()), [
    { attemptId: session.attemptId, sessionId: session.attemptId },
  ]);
  assert.equal((await requests.close[0].response()).status(), 202);
  await page.close();
  console.log('PASS connecting and active guide preserve focus, advancing playback, live tracks and one session across scroll, dock and resize');
}

async function scrollIntoForm(page, step) {
  await page.locator('#contact').evaluate((section) => {
    window.scrollTo({ top: section.getBoundingClientRect().top + scrollY - innerHeight, behavior: 'instant' });
  });
  while (await step.evaluate((element) => element.getBoundingClientRect().bottom > innerHeight * 0.93)) {
    const previous = await page.evaluate(() => scrollY);
    await page.mouse.wheel(0, 80);
    await page.waitForFunction((top) => scrollY > top, previous, { timeout: 5_000 });
    await settleScroll(page);
  }
}

async function expectDocked(guide, step) {
  const panel = await guide.boundingBox();
  const steps = await step.evaluate((element) => {
    const { top, left, width } = element.parentElement.getBoundingClientRect();
    return { top, left, width };
  });
  assert.ok(Math.abs(panel.x - steps.left) < 2, `Guide aligns with the enquiry steps: ${JSON.stringify({ panel, steps })}`);
  assert.ok(Math.abs(panel.width - steps.width) < 2, `Guide fits the enquiry card width: ${JSON.stringify({ panel, steps })}`);
  const gap = steps.top - panel.y - panel.height;
  assert.ok(gap >= 0 && gap <= maxDockGap, `Guide sits immediately above the enquiry steps: ${gap}px`);
}

async function idleDocksAboveSteps(browser) {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const mobile = viewport.width < 1024;
    const { page, guide, start, requests } = await openHomepage(browser, {
      viewport,
      isMobile: mobile,
      hasTouch: mobile,
    });
    const step = page.getByText('Step 1 of 4');
    await start.focus();
    await scrollIntoForm(page, step);
    await expectDocked(guide, step);
    if (!mobile) {
      const image = guide.locator('img');
      const frame = await image.boundingBox();
      const steps = await step.locator('..').boundingBox();
      assert.ok(frame.width < 280 && frame.height > 175 && frame.height >= frame.width * 0.9,
        `The desktop dock is narrower and taller than the old 280×175 frame at ${viewport.width}px: ${JSON.stringify(frame)}`);
      assert.ok(Math.abs(frame.x + frame.width / 2 - steps.x - steps.width / 2) < 2,
        `The guide's portrait is centred above the form steps at ${viewport.width}px`);
      assert.equal(await image.evaluate((element) => getComputedStyle(element).objectFit), 'cover');
    }
    await expectSameFocus(start);
    await start.click({ trial: true });
    assert.equal(requests.start.length, 0);
    assert.equal(await page.evaluate(() => window.avatarScroll.microphoneTracks.length), 0);
    await page.close();
  }
  console.log('PASS the idle voice guide docks above the enquiry steps on desktop and mobile without requesting the microphone');
}

async function dockKeepsItsSizeAcrossVoiceStates(browser) {
  const { page, guide, start } = await openHomepage(browser, {
    viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference',
  });
  try {
    const step = page.getByText('Step 1 of 4', { exact: true });
    const image = guide.locator('img');
    const video = guide.locator('video');
    await page.evaluate(() => document.fonts.ready);
    await scrollIntoForm(page, step);
    await expectDocked(guide, step);
    await start.click({ trial: true });
    await page.waitForFunction((preview) => preview.currentTime > 0, await video.elementHandle());
    const frame = await video.boundingBox();
    const steps = await step.boundingBox();
    const expectSameFrame = async (media) => {
      assert.deepEqual(await media.boundingBox(), frame);
      assert.deepEqual(await step.boundingBox(), steps);
      assert.equal(await media.evaluate((element) => getComputedStyle(element).objectFit), 'cover');
    };
    await expectSameFrame(image);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await video.waitFor({ state: 'detached' });
    await expectSameFrame(image);

    await page.evaluate(() => { window.avatarScroll.connectionHeld = true; });
    await start.click();
    await guide.getByText('Connecting the voice guide…').waitFor();
    await page.waitForFunction(() => window.avatarScroll.connections.length === 1);
    await expectSameFrame(image);
    await guide.getByRole('button', { name: 'Cancel voice guide' }).click({ trial: true });

    await page.evaluate(() => window.avatarScroll.finishConnecting());
    await guide.getByText('Ready. Ask a question in English.').waitFor();
    await expectSameFrame(video);
    const close = guide.getByRole('button', { name: 'Close voice guide' });
    // A trial click can scroll the page before the retry state is measured.
    assert.equal(await close.evaluate((button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }), true, 'Close is clickable without scrolling the page');

    const scrollBeforeDisconnect = await page.evaluate(() => scrollY);
    await page.evaluate(() => window.avatarScroll.disconnect());
    await guide.getByText('The voice guide disconnected.').waitFor();
    await settleScroll(page);
    assert.equal(await page.evaluate(() => scrollY), scrollBeforeDisconnect);
    await expectSameFrame(image);
    const retry = guide.getByRole('button', { name: 'Try again' });
    await expectSameFocus(retry);
    await retry.click({ trial: true });
    console.log('PASS preview, fallback, connecting, ready and retry share a docked frame and keep the form steps in place');
  } finally {
    await page.close();
  }
}

async function liveDockPreservesForm(browser) {
  const { page, notice, guide, start, requests } = await openHomepage(browser, {
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
  });
  await notice.getByRole('button', { name: 'Decline' }).click();
  await page.evaluate(() => { window.avatarScroll.connectionHeld = true; });
  await start.click();
  await page.waitForFunction(() => window.avatarScroll.connections.length === 1);
  const cancel = guide.getByRole('button', { name: 'Cancel voice guide' });
  await scrollToServices(page);
  await expectCorner(guide, cancel);
  const firstStep = page.getByText('Step 1 of 4');
  await scrollIntoForm(page, firstStep);
  await expectDocked(guide, firstStep);
  await cancel.click({ trial: true });
  await expectSameFocus(cancel);

  await page.evaluate(() => window.avatarScroll.finishConnecting());
  await guide.getByRole('status').getByText('Ready. Ask a question in English.').waitFor();
  const player = guide.locator('video');
  const originalVideo = await player.elementHandle();
  const initialTime = await player.evaluate((video) => video.currentTime);
  const name = page.getByPlaceholder('John Smith');
  const next = page.getByRole('button', { name: 'Continue' });
  await name.click();
  await name.fill('Local Browser Check');
  await next.click();
  const secondStep = page.getByText('Step 2 of 4');
  await secondStep.waitFor();
  const email = page.locator('input[type="email"]');
  await email.click();
  await email.fill('local-browser@example.test');

  const contactScroll = await page.evaluate(() => scrollY);
  await scrollToServices(page);
  await expectCorner(guide, guide.getByRole('button', { name: 'Close voice guide' }));
  await expectSameFocus(email);
  await scrollIntoForm(page, secondStep);
  await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), contactScroll);
  await settleScroll(page);
  await expectDocked(guide, secondStep);
  await expectSameFocus(email);
  assert.equal(await email.inputValue(), 'local-browser@example.test');
  await next.click({ trial: true });
  const back = page.locator('#contact form').getByRole('button', { name: '', exact: true });
  await back.click();
  assert.equal(await name.inputValue(), 'Local Browser Check');

  await page.waitForFunction((time) => window.avatarScroll.connections[0].video.currentTime > time, initialTime);
  assert.equal(await player.evaluate((video, original) => video === original && !video.paused, originalVideo), true);
  assert.deepEqual(await player.evaluate((video) => video.srcObject.getTracks().map((track) => [track.kind, track.readyState]).sort()), [
    ['audio', 'live'], ['video', 'live'],
  ]);
  assert.equal(await page.evaluate(() => window.avatarScroll.microphoneTracks.length), 1);
  assert.equal(requests.start.length, 1);
  const session = await (await requests.start[0].response()).json();
  await firstStep.evaluate((step) => {
    window.scrollBy({ top: step.parentElement.getBoundingClientRect().top - innerHeight * 0.64, behavior: 'instant' });
  });
  await settleScroll(page);
  await expectDocked(guide, firstStep);
  const [response] = await Promise.all([
    page.waitForResponse((result) => result.url() === origin + sessionPath && result.request().method() === 'DELETE', { timeout: 5_000 }),
    guide.getByRole('button', { name: 'Close voice guide' }).click(),
  ]);
  await guide.getByRole('status').getByText('Voice conversation ended.').waitFor();
  assert.equal(response.status(), 202);
  assert.deepEqual(requests.close.map((request) => request.postDataJSON()), [
    { attemptId: session.attemptId, sessionId: session.attemptId },
  ]);
  await page.close();
  console.log('PASS mobile connection and live playback dock through one session while the enquiry keeps its step, input and focus');
}

async function enquiryDoesNotRenewVoiceIdleDeadline(browser) {
  const { page, guide, start, requests } = await openHomepage(browser, {
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  });
  await page.clock.install();
  await start.click();
  const close = guide.getByRole('button', { name: 'Close voice guide' });
  await close.waitFor();
  const readyAt = await page.evaluate(() => window.avatarScroll.connections[0].readyAt);

  await page.clock.fastForward(35_000);
  await scrollToServices(page);
  await expectCorner(guide, close);
  const step = page.getByText('Step 1 of 4');
  await scrollIntoForm(page, step);
  await expectDocked(guide, step);
  const name = page.getByPlaceholder('John Smith');
  await name.click();
  await page.keyboard.type('Local Browser Check');
  assert.equal(await name.inputValue(), 'Local Browser Check');

  const elapsed = await page.evaluate((startTime) => Date.now() - startTime, readyAt);
  assert.ok(elapsed < 58_000, 'Scroll and type before the original idle deadline');
  await page.clock.pauseAt(readyAt + 58_000);
  assert.equal(await close.isVisible(), true, 'The silent call is still ready just before the 60-second deadline');

  const idle = guide.getByRole('status').getByText('The voice conversation ended after a period of silence.', { exact: false });
  const [closeNotice] = await Promise.all([
    page.waitForResponse((response) =>
      response.url() === origin + sessionPath && response.request().method() === 'DELETE', { timeout: 5_000 }),
    idle.waitFor({ timeout: 5_000 }),
    page.clock.fastForward(3_000),
  ]);
  assert.equal(closeNotice.status(), 202);
  assert.equal(await page.evaluate(() => window.avatarScroll.microphoneTracks[0].readyState), 'ended');
  assert.equal(await name.inputValue(), 'Local Browser Check');
  assert.equal(requests.start.length, 1);
  const { attemptId } = await (await requests.start[0].response()).json();
  assert.deepEqual(requests.close.map((request) => request.postDataJSON()), [{ attemptId, sessionId: attemptId }]);
  await page.close();
  console.log('PASS scrolling and typing in the enquiry preserve the 60-second voice idle deadline and the form value');
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.HOMEPAGE_AVATAR_TEST_CHROME || undefined,
    ignoreDefaultArgs: ['--hide-scrollbars'],
  });

  try {
    if (process.argv.includes('--direct-contact')) {
      await directContactAndFastReverse(browser);
      return;
    }
    if (!process.argv.includes('--contact')) {
      await directContactAndFastReverse(browser);
      await idleScroll(browser);
      await welcomeAndTravel(browser);
      await cancelFromCorner(browser);
      await mediaFollowsScroll(browser);
    }
    await idleDocksAboveSteps(browser);
    await dockKeepsItsSizeAcrossVoiceStates(browser);
    await liveDockPreservesForm(browser);
    await enquiryDoesNotRenewVoiceIdleDeadline(browser);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
